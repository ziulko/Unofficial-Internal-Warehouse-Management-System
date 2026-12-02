package pl.uiwms.messaging;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/chat")
public class ChatController {
    private final ChatService service;private final ChatFiles files;
    public ChatController(ChatService service,ChatFiles files){this.service=service;this.files=files;}
    public record Direct(@Positive long userId){}
    public record Group(@NotBlank @Size(max=160) String name,@NotNull @Size(max=100) List<@NotNull @Positive Long> memberIds,String expectedVersion){}
    public record Saved(@NotNull Boolean saved){}
    public record Payload(@NotNull String body,@NotNull UUID clientId){}
    public record Read(@Positive long throughId){}
    public record Settings(@Min(1) @Max(3650) int retentionDays,@NotBlank @Pattern(regexp="[0-9a-fA-F]{16}") String expectedVersion,Boolean acknowledgeShorterRetention){}
    @GetMapping("/context") public Object context(Authentication a){return service.context(a);}
    @GetMapping("/contacts") public Object contacts(Authentication a,@RequestParam(defaultValue="") String q){return service.contacts(a,q);}
    @GetMapping("/channels") public Object channels(Authentication a){return service.conversations(a);}
    @PostMapping("/direct") public Object direct(Authentication a,@Valid @RequestBody Direct input){return Map.of("id",service.direct(a,input.userId()));}
    @PostMapping("/groups") public Object group(Authentication a,@Valid @RequestBody Group input){return Map.of("id",service.group(a,input.name(),input.memberIds()));}
    @PostMapping("/channels/{id}/members") public void members(Authentication a,@PathVariable long id,@Valid @RequestBody Group input){if(input.expectedVersion()==null)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Odśwież skład grupy przed zapisem.");service.editGroup(a,id,input.name(),input.memberIds(),input.expectedVersion());}
    @PostMapping("/channels/{id}/leave") public void leave(Authentication a,@PathVariable long id){service.leave(a,id);}
    @GetMapping("/channels/{id}") public Object channel(Authentication a,@PathVariable long id){return service.detail(a,id);}
    @GetMapping("/channels/{id}/messages") public Object messages(Authentication a,@PathVariable long id,@RequestParam(required=false) Long before,@RequestParam(required=false) Long after){return service.messages(a,id,before,after);}
    @PostMapping(value="/channels/{id}/messages",consumes=MediaType.MULTIPART_FORM_DATA_VALUE) public Object send(Authentication a,@PathVariable long id,@RequestPart("payload") @Valid Payload input,@RequestParam(required=false) List<MultipartFile> files){return service.send(a,id,input.body(),input.clientId(),files);}
    @PostMapping("/channels/{id}/read") public void read(Authentication a,@PathVariable long id,@Valid @RequestBody Read input){service.read(a,id,input.throughId());}
    @GetMapping("/bookmarks") public Object bookmarks(Authentication a,@RequestParam(required=false) Long before){return service.bookmarks(a,before);}
    @PostMapping("/messages/{id}/bookmark") public Object bookmark(Authentication a,@PathVariable long id,@Valid @RequestBody Saved input){return service.bookmark(a,id,input.saved());}
    @GetMapping("/attachments/{id}") public ResponseEntity<FileSystemResource> download(Authentication a,@PathVariable UUID id){var file=service.attachment(a,id);var path=files.path(UUID.fromString(file.get("blob_id").toString()));if(!Files.isRegularFile(path))throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Plik jest chwilowo niedostępny. Spróbuj ponownie.");return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM).contentLength(((Number)file.get("byte_size")).longValue()).header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename((String)file.get("filename"),StandardCharsets.UTF_8).build().toString()).header("X-Content-Type-Options","nosniff").header(HttpHeaders.CACHE_CONTROL,"private, no-store").body(new FileSystemResource(path));}
    @GetMapping("/settings") public Object settings(Authentication a){return service.settings(a);}
    @PostMapping("/settings") public void settings(Authentication a,@Valid @RequestBody Settings input){service.settings(a,input.retentionDays(),input.expectedVersion(),Boolean.TRUE.equals(input.acknowledgeShorterRetention()));}
}
