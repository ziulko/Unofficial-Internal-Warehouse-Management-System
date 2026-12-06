package pl.uiwms.identity;

import java.util.Collection;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.User;

public class AccountPrincipal extends User {
    private final long userId;
    private final long securityVersion;
    public AccountPrincipal(long userId, String username, String hash, boolean enabled, Collection<? extends GrantedAuthority> authorities, long securityVersion) {
        super(username, hash, enabled, true, true, true, authorities);
        this.userId = userId; this.securityVersion = securityVersion;
    }
    public long userId() { return userId; }
    public long securityVersion() { return securityVersion; }
}
