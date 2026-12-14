package pl.uiwms.operations;
import java.io.IOException;
import java.util.Set;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;
import pl.uiwms.identity.CurrentAccess;

public class MaintenanceFilter extends OncePerRequestFilter {
 private final OperationsService operations;private final CurrentAccess access;
 public MaintenanceFilter(OperationsService operations,CurrentAccess access){this.operations=operations;this.access=access;}
 public static void reject(HttpServletResponse response)throws IOException{response.setStatus(503);response.setHeader("Retry-After","30");response.setContentType("application/json;charset=UTF-8");response.getWriter().write("{\"code\":\"MAINTENANCE\",\"message\":\"Trwa przerwa techniczna. Spróbuj ponownie po jej zakończeniu.\"}");}
 @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain)throws ServletException,IOException{
  String uri=request.getRequestURI();if(!uri.startsWith("/api/")||Set.of("/api/v1/system/maintenance","/api/v1/auth/csrf","/api/v1/auth/logout").contains(uri)){chain.doFilter(request,response);return;}
  final java.util.Map<String,Object> state;try{state=operations.maintenance();}catch(Exception error){reject(response);return;}
  boolean active=Boolean.TRUE.equals(state.get("active")),admin=Boolean.TRUE.equals(state.get("adminAllowed"));String epoch=state.getOrDefault("epoch","").toString();
  var auth=SecurityContextHolder.getContext().getAuthentication();boolean authenticated=auth!=null&&auth.isAuthenticated()&&!(auth instanceof AnonymousAuthenticationToken);
  var session=request.getSession(false);
  if(authenticated&&!uri.equals("/api/v1/auth/login")){
   String previous=session==null?"":java.util.Objects.toString(session.getAttribute("maintenanceEpoch"),"");
   if(!epoch.equals(previous)){if(session!=null)session.invalidate();SecurityContextHolder.clearContext();if(active)reject(response);else response.setStatus(401);return;}
  }
  if(active){
   if(uri.equals("/api/v1/auth/login")&&admin){chain.doFilter(request,response);return;}
   boolean allowed=false;if(admin&&authenticated){try{var user=access.user(auth);allowed=user.role().equals("OWNER")||user.canAccessMaintenance();}catch(Exception ignored){}}
   if(!allowed){if(session!=null)session.invalidate();SecurityContextHolder.clearContext();reject(response);return;}
  }
  chain.doFilter(request,response);
 }
}
