package pl.uiwms.organization;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@Service
public class OrganizationAccess {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;

    /**
     * Przygotowuję obiekt OrganizationAccess z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     */
    public OrganizationAccess(JdbcTemplate jdbc, CurrentAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    /**
     * Odczytuję aktywne konto, sprawdzam wersję sesji i składam jego bieżące uprawnienia.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil aktywnej sesji z aktualnymi uprawnieniami
     */
    public CurrentAccess.SessionUser user(Authentication auth) {
        return access.user(auth);
    }

    /**
     * Sprawdzam lub przygotowuję wskazane uprawnienie w jego zakresie.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param code kod elementu lub wynik operacji ({@code String})
     * @param dept identyfikator lub dane działu ({@code Long})
     * @return true, jeśli iam.has_permission potwierdzi prawo w podanym zakresie
     */
    public boolean permission(long user, String code, Long dept) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject("SELECT iam.has_permission(?,?,?)", Boolean.class, user, code, dept)
        );
    }

    /**
     * Sprawdzam, czy operację wykonuje właściciel firmy.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return true, jeśli bieżące konto ma rolę OWNER
     */
    public boolean owner(Authentication auth) {
        return user(auth).role().equals("OWNER");
    }

    /**
     * Sprawdzam możliwość powoływania i odwoływania szefów działów.
     * Zapytania obejmują tabele: org.department_supervision.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true dla właściciela lub członka zarządu nadzorującego dział z prawem organization.heads.manage
     */
    public boolean canManageHeads(Authentication auth, long dept) {
        var u = user(auth);
        return (
            owner(auth) ||
            (board(u.id()) &&
                permission(u.id(), "organization.heads.manage", dept) &&
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM org.department_supervision WHERE department_id=? AND board_user_id=?",
                    Integer.class,
                    dept,
                    u.id()
                ) == 1)
        );
    }

    /**
     * Sprawdzam możliwość złożenia wniosku o odwołanie z zarządu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return true dla osoby innej niż właściciel, która jest członkiem zarządu lub administratorem z globalnym organization.manage
     */
    public boolean canRequestBoardRemoval(Authentication auth) {
        var u = user(auth);
        return (
            !owner(auth) &&
            ((u.role().equals("ADMIN") && permission(u.id(), "organization.manage", null)) ||
                board(u.id()))
        );
    }

    /**
     * Sprawdzam dostęp administracyjny do organizacji na podstawie właściciela albo zarządzania dostępem i organization.manage.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return true dla właściciela albo konta mogącego zarządzać dostępem z globalnym organization.manage
     */
    public boolean administrator(Authentication auth) {
        var u = user(auth);
        return (
            u.role().equals("OWNER") ||
            (u.canManageAccess() && permission(u.id(), "organization.manage", null))
        );
    }

    /**
     * Sprawdzam bieżące członkostwo konta w zarządzie przez funkcję SQL org.is_board_member.
     * @param user bieżący użytkownik lub login ({@code long})
     * @return true, jeśli org.is_board_member potwierdzi członkostwo konta w zarządzie
     */
    public boolean board(long user) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject("SELECT org.is_board_member(?)", Boolean.class, user)
        );
    }

    /**
     * Sprawdzam członkostwo w zakresie organizacji firmy i grup.
     * @param employee pracownik objęty operacją ({@code long})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli org.is_current_member potwierdzi aktualne członkostwo pracownika w dziale
     */
    public boolean member(long employee, long dept) {
        return Boolean.TRUE.equals(
            jdbc.queryForObject("SELECT org.is_current_member(?,?)", Boolean.class, employee, dept)
        );
    }

    /**
     * Sprawdzam nadzór nad wskazanym działem.
     * Zapytania obejmują tabele: org.department_supervision.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true dla administratora organizacji albo członka zarządu nadzorującego ten dział z prawem organization.heads.manage
     */
    public boolean oversees(Authentication auth, long dept) {
        var u = user(auth);
        return (
            administrator(auth) ||
            (board(u.id()) &&
                permission(u.id(), "organization.heads.manage", dept) &&
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM org.department_supervision WHERE department_id=? AND board_user_id=?",
                    Integer.class,
                    dept,
                    u.id()
                ) == 1)
        );
    }

    /**
     * Sprawdzam funkcję szefa działu w aktualnym zakresie.
     * Zapytania obejmują tabele: iam.user_roles, iam.roles.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli konto ma aktualne członkostwo pracownika i rolę DEPARTMENT_HEAD w tym dziale
     */
    public boolean head(Authentication auth, long dept) {
        var u = user(auth);
        return (
            u.employeeId() != null &&
            member(u.employeeId(), dept) &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ur.department_id=? AND r.code='DEPARTMENT_HEAD'",
                Integer.class,
                u.id(),
                dept
            ) > 0
        );
    }

    /**
     * Sprawdzam prawo zarządzania grupami w dziale wraz z wymaganym nadzorem albo funkcją szefa.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param dept identyfikator lub dane działu ({@code long})
     * @return true, jeśli konto ma groups.manage i nadzoruje dział albo jest jego szefem
     */
    public boolean groups(Authentication auth, long dept) {
        var u = user(auth);
        return (
            permission(u.id(), "groups.manage", dept) && (oversees(auth, dept) || head(auth, dept))
        );
    }

    /**
     * Wymagam dostępu do organizacji firmy i grup.
     * @param allowed warunek dostępu; false powoduje odmowę HTTP 403 ({@code boolean})
     * Nie zwracam wartości.
     */
    public void require(boolean allowed) {
        if (!allowed) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Brak uprawnień w tym zakresie organizacji."
            );
        }
    }
}
