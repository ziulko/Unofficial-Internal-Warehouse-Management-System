package pl.uiwms.securityevents;

import java.util.UUID;

// Only server-derived identifiers and fixed enum values enter this request scope.
public final class SecurityEventContext {

    static final ThreadLocal<State> CURRENT = new ThreadLocal<>();

    static final class State {

        final UUID requestId = UUID.randomUUID();
        final boolean login;
        Long actor, target;
        SecurityEventType type;
        SecurityReason reason;

        /**
         * Przygotowuję obiekt State z przekazanych danych i zależności.
         * @param login flaga oznaczająca kontekst żądania logowania ({@code boolean})
         */
        State(boolean login) {
            this.login = login;
        }
    }

    /**
     * Przygotowuję obiekt SecurityEventContext z przekazanych danych i zależności.
     */
    private SecurityEventContext() {}

    /**
     * Odczytuję lub generuję identyfikator korelacji żądania.
     * @return wynik operacji w postaci UUID
     */
    public static UUID requestId() {
        var state = CURRENT.get();
        return state == null ? null : state.requestId;
    }

    /**
     * Ustalam autora wykonywanej operacji.
     * @param id identyfikator zasobu objętego operacją zdarzeń bezpieczeństwa ({@code long})
     * Nie zwracam wartości.
     */
    public static void actor(long id) {
        var state = CURRENT.get();
        if (state != null) {
            state.actor = id;
        }
    }

    /**
     * Ustalam konto, którego dotyczy próba logowania, bez utrwalania surowego loginu w zdarzeniu.
     * @param id identyfikator zasobu objętego operacją zdarzeń bezpieczeństwa ({@code long})
     * Nie zwracam wartości.
     */
    public static void loginTarget(long id) {
        var state = CURRENT.get();
        if (state != null && state.login) {
            state.target = id;
        }
    }

    /**
     * Zapisuję oznaczenie wyniku operacji w jej kontekście.
     * @param type typ elementu ({@code SecurityEventType})
     * @param reason powód zmiany ({@code SecurityReason})
     * Nie zwracam wartości.
     */
    public static void mark(SecurityEventType type, SecurityReason reason) {
        var state = CURRENT.get();
        if (state != null) {
            state.type = type;
            state.reason = reason;
            if (type == SecurityEventType.AUTH_LOGIN_FAILED) {
                state.actor = null;
            }
        }
    }
}
