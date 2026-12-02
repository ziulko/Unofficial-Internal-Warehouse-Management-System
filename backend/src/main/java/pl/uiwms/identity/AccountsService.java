package pl.uiwms.identity;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccountsService {
    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final PasswordEncoder encoder;
    private final SecureRandom random = new SecureRandom();
    private static final List<String> EDITABLE = List.of("compensation.read", "compensation.manage", "credentials.reset", "accounts.create", "access.manage");
    public AccountsService(JdbcTemplate jdbc, CurrentAccess access, PasswordEncoder encoder) { this.jdbc = jdbc; this.access = access; this.encoder = encoder; }

    public record Event(long id, String action, String actor, LocalDateTime occurredAt) {}
    public record Account(long id, String username, String role, boolean mustChangePassword, boolean canResetPassword,
        boolean canManagePermissions, List<String> deniedPermissions, boolean historyVisible, List<Event> history) {}
    public record Created(long userId, String username, String oneTimePassword) {}
    public record ResetResult(String oneTimePassword) {}
    private record Target(long id, String username, String role, boolean mustChangePassword) {}

    private Target target(long employeeId) {
        var users = jdbc.query("""
            SELECT u.id, u.username, c.must_change_password,
              CASE WHEN EXISTS (SELECT 1 FROM iam.company_owner o WHERE o.user_id=u.id) THEN 'OWNER'
                WHEN EXISTS (SELECT 1 FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id
                WHERE ur.user_id=u.id AND ur.department_id IS NULL AND r.code='ADMIN') THEN 'ADMIN' ELSE 'USER' END role
            FROM iam.users u JOIN iam.credentials c ON c.user_id=u.id WHERE u.employee_id=?
            """, (rs, row) -> new Target(rs.getLong("id"), rs.getString("username"), rs.getString("role"), rs.getBoolean("must_change_password")), employeeId);
        return users.isEmpty() ? null : users.getFirst();
    }
    public Account account(Authentication auth, long employeeId) {
        var actor = access.user(auth);
        boolean self = actor.employeeId() != null && actor.employeeId() == employeeId;
        if (!self) access.require(auth, false);
        var target = target(employeeId);
        if (target == null) return null;
        boolean manage = actor.canManageAccess() && actor.id() != target.id() && !target.role().equals("OWNER") && (!target.role().equals("ADMIN") || actor.role().equals("OWNER"));
        boolean reset = canReset(actor, target);
        boolean historyVisible = self || actor.canReadAccountHistory();
        var denied = manage ? jdbc.queryForList("SELECT permission_code FROM iam.user_permission_overrides WHERE user_id=? AND department_id IS NULL AND effect='DENY' ORDER BY permission_code", String.class, target.id()) : List.<String>of();
        return new Account(target.id(), target.username(), target.role(), target.mustChangePassword(), reset, manage, denied,
            historyVisible, historyVisible ? history(target.id()) : List.of());
    }
    public List<Event> ownHistory(Authentication auth) { return history(access.user(auth).id()); }
    private List<Event> history(long userId) {
        return jdbc.query("""
            SELECT TOP (100) e.id, e.action, u.display_name, e.occurred_at FROM audit.events e
            LEFT JOIN iam.users u ON u.id=e.actor_user_id
            WHERE e.entity_type='user' AND e.entity_id=? ORDER BY e.id DESC
            """, (rs, row) -> new Event(rs.getLong("id"), rs.getString("action"), rs.getString("display_name"), rs.getTimestamp("occurred_at").toLocalDateTime()), Long.toString(userId));
    }
    private boolean canReset(CurrentAccess.SessionUser actor, Target target) {
        return actor.canResetPasswords() && actor.id() != target.id() && !target.role().equals("OWNER")
            && (!target.role().equals("ADMIN") || actor.canManageAccess());
    }
    @Transactional
    public Created create(Authentication auth, long employeeId, String username, String password, String role) {
        var actor = access.require(auth, false);
        if (!actor.canCreateAccounts()) throw forbidden();
        if (role == null) role = "EMPLOYEE";
        if (!List.of("EMPLOYEE", "ADMIN").contains(role) || (role.equals("ADMIN") && !actor.canManageAccess())) throw forbidden();
        if (username == null || !username.matches("[A-Za-z0-9._-]{3,100}")) throw bad("Login musi mieć 3–100 znaków: litery bez znaków diakrytycznych, cyfry, kropka, myślnik lub podkreślenie.");
        if (jdbc.queryForObject("SELECT COUNT(*) FROM hr.employees WHERE id=?", Integer.class, employeeId) == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        boolean generated = password == null || password.isEmpty();
        String secret = generated ? generate() : password;
        validatePassword(secret);
        Long id = jdbc.queryForObject("INSERT iam.users(employee_id, username, display_name) OUTPUT INSERTED.id SELECT id, ?, first_name+N' '+last_name FROM hr.employees WHERE id=?", Long.class, username, employeeId);
        jdbc.update("INSERT iam.credentials(user_id, password_hash, must_change_password) VALUES (?, ?, 1)", id, encoder.encode(secret));
        jdbc.update("INSERT iam.user_roles(user_id, role_id, assigned_by) SELECT ?, id, ? FROM iam.roles WHERE code=?", id, actor.id(), role);
        audit(actor.id(), id, "account.create");
        return new Created(id, username, generated ? secret : null);
    }
    @Transactional
    public ResetResult reset(Authentication auth, long employeeId, String newPassword) {
        var actor = access.require(auth, false);
        var target = target(employeeId);
        if (target == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (!canReset(actor, target)) throw forbidden();
        boolean generated = newPassword == null || newPassword.isEmpty();
        String secret = generated ? generate() : newPassword;
        validatePassword(secret);
        jdbc.update("UPDATE iam.credentials SET password_hash=?, must_change_password=1, security_version=security_version+1, changed_at=SYSUTCDATETIME() WHERE user_id=?", encoder.encode(secret), target.id());
        audit(actor.id(), target.id(), "password.reset.admin");
        return new ResetResult(generated ? secret : null);
    }
    @Transactional
    public void changeOwn(Authentication auth, String currentPassword, String newPassword) {
        var actor = access.user(auth);
        validatePassword(newPassword);
        var stored = jdbc.queryForObject("SELECT password_hash FROM iam.credentials WITH (UPDLOCK, HOLDLOCK) WHERE user_id=?", String.class, actor.id());
        if (currentPassword == null || !encoder.matches(currentPassword, stored)) throw bad("Obecne hasło jest nieprawidłowe.");
        if (encoder.matches(newPassword, stored)) throw bad("Nowe hasło musi różnić się od obecnego.");
        jdbc.update("UPDATE iam.credentials SET password_hash=?, must_change_password=0, security_version=security_version+1, changed_at=SYSUTCDATETIME() WHERE user_id=?", encoder.encode(newPassword), actor.id());
        audit(actor.id(), actor.id(), "password.change.self");
    }
    @Transactional
    public void permissions(Authentication auth, long employeeId, String role, List<String> denied) {
        var actor = access.require(auth, false);
        var target = target(employeeId);
        if (!actor.canManageAccess() || target == null || target.id() == actor.id() || target.role().equals("OWNER")) throw forbidden();
        if ((target.role().equals("ADMIN") || "ADMIN".equals(role)) && !actor.role().equals("OWNER")) throw forbidden();
        if (role == null || !List.of("EMPLOYEE", "ADMIN").contains(role) || denied == null || !EDITABLE.containsAll(denied)) throw bad("Nieprawidłowe ustawienia dostępu.");
        jdbc.update("DELETE ur FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ur.department_id IS NULL AND r.code IN ('EMPLOYEE','ADMIN')", target.id());
        jdbc.update("INSERT iam.user_roles(user_id, role_id, assigned_by) SELECT ?, id, ? FROM iam.roles WHERE code=?", target.id(), actor.id(), role);
        for (String permission : EDITABLE) {
            jdbc.update("DELETE FROM iam.user_permission_overrides WHERE user_id=? AND department_id IS NULL AND permission_code=?", target.id(), permission);
            if (denied.contains(permission)) jdbc.update("INSERT iam.user_permission_overrides(user_id, permission_code, effect, reason, assigned_by) VALUES (?, ?, 'DENY', N'Ograniczenie nadane w panelu konta', ?)", target.id(), permission, actor.id());
        }
        // Expire sessions to ensure navigation reflects the new role immediately.
        jdbc.update("UPDATE iam.credentials SET security_version=security_version+1 WHERE user_id=?", target.id());
        audit(actor.id(), target.id(), "access.change");
    }
    private String generate() { byte[] bytes = new byte[18]; random.nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes) + "!aA1"; }
    private void validatePassword(String value) {
        if (value == null || value.length() < 12 || value.getBytes(StandardCharsets.UTF_8).length > 72 || value.isBlank())
            throw bad("Hasło musi mieć minimum 12 znaków i maksymalnie 72 bajty UTF-8.");
    }
    private void audit(long actor, long target, String action) { jdbc.update("INSERT audit.events(actor_user_id, action, entity_type, entity_id) VALUES (?, ?, 'user', ?)", actor, action, Long.toString(target)); }
    private ResponseStatusException forbidden() { return new ResponseStatusException(HttpStatus.FORBIDDEN); }
    private ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
}
