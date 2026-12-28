package pl.uiwms.identity;

import java.util.Collection;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.User;

public class AccountPrincipal extends User {

    private final long userId;
    private final long securityVersion;

    /**
     * Przygotowuję obiekt AccountPrincipal z przekazanych danych i zależności.
     * @param userId identyfikator konta użytkownika ({@code long})
     * @param username login konta ({@code String})
     * @param hash suma kontrolna danych ({@code String})
     * @param enabled docelowy stan aktywności ({@code boolean})
     * @param authorities uprawnienia przekazane do Spring Security ({@code Collection<? extends GrantedAuthority>})
     * @param securityVersion wersja bezpieczeństwa konta i jego sesji ({@code long})
     */
    public AccountPrincipal(
        long userId,
        String username,
        String hash,
        boolean enabled,
        Collection<? extends GrantedAuthority> authorities,
        long securityVersion
    ) {
        super(username, hash, enabled, true, true, true, authorities);
        this.userId = userId;
        this.securityVersion = securityVersion;
    }

    /**
     * Odczytuję identyfikator konta dla wskazanej tożsamości.
     * @return liczba lub identyfikator ustalony przez metodę
     */
    public long userId() {
        return userId;
    }

    /**
     * Udostępniam wersję bezpieczeństwa konta do sprawdzenia ważności sesji.
     * @return liczba lub identyfikator ustalony przez metodę
     */
    public long securityVersion() {
        return securityVersion;
    }
}
