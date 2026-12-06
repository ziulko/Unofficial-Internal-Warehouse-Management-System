package pl.uiwms.securityevents;

import java.util.UUID;

// Only server-derived identifiers and fixed enum values enter this request scope.
public final class SecurityEventContext {
    static final ThreadLocal<State> CURRENT=new ThreadLocal<>();
    static final class State {
        final UUID requestId=UUID.randomUUID();
        final boolean login;
        Long actor,target;
        SecurityEventType type;
        SecurityReason reason;
        State(boolean login){this.login=login;}
    }
    private SecurityEventContext(){}
    public static UUID requestId(){var state=CURRENT.get();return state==null?null:state.requestId;}
    public static void actor(long id){var state=CURRENT.get();if(state!=null)state.actor=id;}
    public static void loginTarget(long id){var state=CURRENT.get();if(state!=null&&state.login)state.target=id;}
    public static void mark(SecurityEventType type,SecurityReason reason){var state=CURRENT.get();if(state!=null){state.type=type;state.reason=reason;if(type==SecurityEventType.AUTH_LOGIN_FAILED)state.actor=null;}}
}
