package pl.uiwms.organization;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@Service
public class OrganizationAccess {
    private final JdbcTemplate jdbc;private final CurrentAccess access;
    public OrganizationAccess(JdbcTemplate jdbc,CurrentAccess access){this.jdbc=jdbc;this.access=access;}
    public CurrentAccess.SessionUser user(Authentication auth){return access.user(auth);}
    public boolean permission(long user,String code,Long dept){return Boolean.TRUE.equals(jdbc.queryForObject("SELECT iam.has_permission(?,?,?)",Boolean.class,user,code,dept));}
    public boolean owner(Authentication auth){return user(auth).role().equals("OWNER");}
    public boolean canManageHeads(Authentication auth,long dept){var u=user(auth);return owner(auth)||(board(u.id())&&permission(u.id(),"organization.heads.manage",dept)&&jdbc.queryForObject("SELECT COUNT(*) FROM org.department_supervision WHERE department_id=? AND board_user_id=?",Integer.class,dept,u.id())==1);}
    public boolean canRequestBoardRemoval(Authentication auth){var u=user(auth);return !owner(auth)&&((u.role().equals("ADMIN")&&permission(u.id(),"organization.manage",null))||board(u.id()));}
    public boolean administrator(Authentication auth){var u=user(auth);return u.role().equals("OWNER")||(u.canManageAccess()&&permission(u.id(),"organization.manage",null));}
    public boolean board(long user){return Boolean.TRUE.equals(jdbc.queryForObject("SELECT org.is_board_member(?)",Boolean.class,user));}
    public boolean member(long employee,long dept){return Boolean.TRUE.equals(jdbc.queryForObject("SELECT org.is_current_member(?,?)",Boolean.class,employee,dept));}
    public boolean oversees(Authentication auth,long dept){var u=user(auth);return administrator(auth)||(board(u.id())&&permission(u.id(),"organization.heads.manage",dept)&&jdbc.queryForObject("SELECT COUNT(*) FROM org.department_supervision WHERE department_id=? AND board_user_id=?",Integer.class,dept,u.id())==1);}
    public boolean head(Authentication auth,long dept){var u=user(auth);return u.employeeId()!=null&&member(u.employeeId(),dept)&&jdbc.queryForObject("SELECT COUNT(*) FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ur.department_id=? AND r.code='DEPARTMENT_HEAD'",Integer.class,u.id(),dept)>0;}
    public boolean groups(Authentication auth,long dept){var u=user(auth);return permission(u.id(),"groups.manage",dept)&&(oversees(auth,dept)||head(auth,dept));}
    public void require(boolean allowed){if(!allowed)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Brak uprawnień w tym zakresie organizacji.");}
}
