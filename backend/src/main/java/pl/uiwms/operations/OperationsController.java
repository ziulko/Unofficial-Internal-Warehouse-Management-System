package pl.uiwms.operations;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
@RestController @RequestMapping("/api/v1")
public class OperationsController {
 private final OperationsService operations;
 public OperationsController(OperationsService operations){this.operations=operations;}
 public record Command(@NotNull @Pattern(regexp="create|validate|restore") String type,String archiveId,@NotBlank @Size(max=200) String password,@NotBlank String confirmation){}
 public record Settings(Map<String,Object> settings,@NotBlank @Size(max=200) String password,@PositiveOrZero long expectedVersion){}
 @GetMapping("/system/maintenance") public Object maintenance(){return operations.publicStatus();}
 @GetMapping("/operations") public Object panel(Authentication auth){return operations.panel(auth);}
 @PostMapping("/operations/jobs") public Object job(Authentication auth,@Valid @RequestBody Command input){return operations.enqueue(auth,input.type(),input.archiveId(),input.password(),input.confirmation());}
 @PostMapping("/operations/settings") public Object settings(Authentication auth,@Valid @RequestBody Settings input){return operations.settings(auth,input.settings()==null?Map.of():input.settings(),input.password(),input.expectedVersion(),false);}
 @PostMapping("/operations/defer") public Object defer(Authentication auth,@Valid @RequestBody Settings input){return operations.settings(auth,Map.of(),input.password(),input.expectedVersion(),true);}
 @GetMapping("/operations/updates") public Object updates(Authentication auth){operations.require(auth,"backups.read");return operations.read("updates.json",Map.of("mode","scaffold","installationAvailable",false,"status","not_checked","branchComparison","unknown","releaseComparison","unknown"));}
 @PostMapping("/operations/updates/check") public Object checkUpdates(Authentication auth){var user=operations.require(auth,"backups.read");operations.write("update-check.request.json",Map.of("requestedBy",user.id(),"requestedAt",java.time.Instant.now().toString()));return Map.of("status","queued");}
 @PostMapping("/operations/updates/install") public Object installUpdate(Authentication auth){operations.require(auth,"backups.configure");throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.NOT_IMPLEMENTED,"Instalacja aktualizacji pozostaje nieaktywna w wersji szkieletowej.");}
}
