package pl.uiwms.identity;

import java.util.Collection;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.User;

public class AccountPrincipal extends User {
    private final long securityVersion;
    public AccountPrincipal(String username, String hash, boolean enabled, Collection<? extends GrantedAuthority> authorities, long securityVersion) {
        super(username, hash, enabled, true, true, true, authorities);
        this.securityVersion = securityVersion;
    }
    public long securityVersion() { return securityVersion; }
}
