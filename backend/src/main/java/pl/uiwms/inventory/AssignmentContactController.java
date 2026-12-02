package pl.uiwms.inventory;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping("/api/v1/inventory/assignments/{id}")
public class AssignmentContactController {
 private final AssignmentContactService service;
 public AssignmentContactController(AssignmentContactService service){this.service=service;}
 public record Request(@NotNull UUID requestId){}
 @PostMapping("/notification") public Object notification(Authentication a,@PathVariable long id,@Valid @RequestBody Request input){return service.send(a,id,input.requestId(),false);}
 @PostMapping("/message") public Object message(Authentication a,@PathVariable long id,@Valid @RequestBody Request input){return service.send(a,id,input.requestId(),true);}
}
