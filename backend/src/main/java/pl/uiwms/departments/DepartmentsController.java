package pl.uiwms.departments;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/departments")
public class DepartmentsController {
    private final DepartmentsService service;
    public DepartmentsController(DepartmentsService service){this.service=service;}
    @GetMapping("/mine") public List<DepartmentsService.Department> mine(Authentication auth){return service.mine(auth);}
    @GetMapping("/{id}") public DepartmentsService.Detail detail(Authentication auth,@PathVariable long id){return service.detail(auth,id);}
    @GetMapping("/{id}/positions/{position}/impact") public DepartmentsService.Impact impact(Authentication auth,@PathVariable long id,@PathVariable long position){return service.impact(auth,id,position);}
    @PostMapping("/{id}/positions") public DepartmentsService.Detail create(Authentication auth,@PathVariable long id,@Valid @RequestBody PositionInput input){return service.save(auth,id,null,input);}
    @PostMapping("/{id}/positions/{position}") public DepartmentsService.Detail save(Authentication auth,@PathVariable long id,@PathVariable long position,@Valid @RequestBody PositionInput input){return service.save(auth,id,position,input);}
    @PostMapping("/{id}/positions/{position}/delete") public DepartmentsService.Detail remove(Authentication auth,@PathVariable long id,@PathVariable long position,@Valid @RequestBody Removal input){return service.remove(auth,id,position,input.expectedVersion());}
    public record PositionInput(@NotBlank @Size(max=160) String name,@Size(max=1000) String description,boolean active,String expectedVersion,
        @Size(max=2000) String duties,List<@NotBlank String> allowedPermissions,List<@NotBlank String> deniedPermissions,Boolean acceptsNewAssignments,String impactToken){}
    public record Removal(@NotBlank String expectedVersion){}
}
