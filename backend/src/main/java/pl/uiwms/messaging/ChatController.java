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

    private final ChatService service;
    private final ChatFiles files;

    /**
     * Przygotowuję obiekt ChatController z przekazanych danych i zależności.
     * @param service serwis realizujący operację biznesową ({@code ChatService})
     * @param files pliki objęte operacją ({@code ChatFiles})
     */
    public ChatController(ChatService service, ChatFiles files) {
        this.service = service;
        this.files = files;
    }

    public record Direct(@Positive long userId) {}

    public record Group(
        @NotBlank @Size(max = 160) String name,
        @NotNull @Size(max = 100) List<@NotNull @Positive Long> memberIds,
        String expectedVersion
    ) {}

    public record Saved(@NotNull Boolean saved) {}

    public record Payload(@NotNull String body, @NotNull UUID clientId) {}

    public record Read(@Positive long throughId) {}

    public record Settings(
        @Min(1) @Max(3650) int retentionDays,
        @NotBlank @Pattern(regexp = "[0-9a-fA-F]{16}") String expectedVersion,
        Boolean acknowledgeShorterRetention
    ) {}

    /**
     * Przygotowuję słowniki, uprawnienia i dane początkowe widoku.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @GetMapping("/context")
    public Object context(Authentication a) {
        return service.context(a);
    }

    /**
     * Odczytuję odbiorców rozmów i wiadomości.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param q tekst wyszukiwania ({@code String})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @GetMapping("/contacts")
    public Object contacts(Authentication a, @RequestParam(defaultValue = "") String q) {
        return service.contacts(a, q);
    }

    /**
     * Odczytuję rozmowy prywatne, grupowe i testowe dostępne dla bieżącego uczestnika.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @GetMapping("/channels")
    public Object channels(Authentication a) {
        return service.conversations(a);
    }

    /**
     * Odnajduję lub tworzę rozmowę bezpośrednią między wskazanymi kontami.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Direct ({@code Direct})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @PostMapping("/direct")
    public Object direct(Authentication a, @Valid @RequestBody Direct input) {
        return Map.of("id", service.direct(a, input.userId()));
    }

    /**
     * Przygotowuję grupę w zakresie rozmów i wiadomości.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Group ({@code Group})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @PostMapping("/groups")
    public Object group(Authentication a, @Valid @RequestBody Group input) {
        return Map.of("id", service.group(a, input.name(), input.memberIds()));
    }

    /**
     * Odczytuję lub sprawdzam uczestników grupy albo wydarzenia.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param input dane operacji opisane przez typ Group ({@code Group})
     * Nie zwracam wartości.
     */
    @PostMapping("/channels/{id}/members")
    public void members(Authentication a, @PathVariable long id, @Valid @RequestBody Group input) {
        if (input.expectedVersion() == null) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Odśwież skład grupy przed zapisem."
            );
        }
        service.editGroup(a, id, input.name(), input.memberIds(), input.expectedVersion());
    }

    /**
     * Usuwam członkostwo w grupie i wynikający z niego dostęp do rozmowy.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * Nie zwracam wartości.
     */
    @PostMapping("/channels/{id}/leave")
    public void leave(Authentication a, @PathVariable long id) {
        service.leave(a, id);
    }

    /**
     * Sprawdzam lub przygotowuję rozmowę grupową dla operacji.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @GetMapping("/channels/{id}")
    public Object channel(Authentication a, @PathVariable long id) {
        return service.detail(a, id);
    }

    /**
     * Odczytuję stronę wiadomości dostępną bieżącemu uczestnikowi rozmowy.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param before stan przed zmianą ({@code Long})
     * @param after stan po zmianie ({@code Long})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    @GetMapping("/channels/{id}/messages")
    public Object messages(
        Authentication a,
        @PathVariable long id,
        @RequestParam(required = false) Long before,
        @RequestParam(required = false) Long after
    ) {
        return service.messages(a, id, before, after);
    }

    /**
     * Wysyłam dane rozmów i wiadomości.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param input dane operacji opisane przez typ Payload ({@code Payload})
     * @param files pliki objęte operacją ({@code List<MultipartFile>})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @PostMapping(value = "/channels/{id}/messages", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Object send(
        Authentication a,
        @PathVariable long id,
        @RequestPart("payload") @Valid Payload input,
        @RequestParam(required = false) List<MultipartFile> files
    ) {
        return service.send(a, id, input.body(), input.clientId(), files);
    }

    /**
     * Przekazuję oznaczenie wiadomości rozmowy jako przeczytanych do wskazanego throughId.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param input dane operacji opisane przez typ Read ({@code Read})
     * Nie zwracam wartości.
     */
    @PostMapping("/channels/{id}/read")
    public void read(Authentication a, @PathVariable long id, @Valid @RequestBody Read input) {
        service.read(a, id, input.throughId());
    }

    /**
     * Odczytuję zapisane wiadomości dostępne dla bieżącego uczestnika.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param before stan przed zmianą ({@code Long})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    @GetMapping("/bookmarks")
    public Object bookmarks(Authentication a, @RequestParam(required = false) Long before) {
        return service.bookmarks(a, before);
    }

    /**
     * Zapisuję lub usuwam osobistą zakładkę chroniącą wiadomość przed retencją.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param input dane operacji opisane przez typ Saved ({@code Saved})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @PostMapping("/messages/{id}/bookmark")
    public Object bookmark(
        Authentication a,
        @PathVariable long id,
        @Valid @RequestBody Saved input
    ) {
        return service.bookmark(a, id, input.saved());
    }

    /**
     * Sprawdzam dostęp i udostępniam wskazany plik do pobrania.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code UUID})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @GetMapping("/attachments/{id}")
    public ResponseEntity<FileSystemResource> download(Authentication a, @PathVariable UUID id) {
        var file = service.attachment(a, id);
        var path = files.path(UUID.fromString(file.get("blob_id").toString()));
        if (!Files.isRegularFile(path)) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Plik jest chwilowo niedostępny. Spróbuj ponownie."
            );
        }
        return ResponseEntity.ok()
            .contentType(MediaType.APPLICATION_OCTET_STREAM)
            .contentLength(((Number) file.get("byte_size")).longValue())
            .header(
                HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment()
                    .filename((String) file.get("filename"), StandardCharsets.UTF_8)
                    .build()
                    .toString()
            )
            .header("X-Content-Type-Options", "nosniff")
            .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
            .body(new FileSystemResource(path));
    }

    /**
     * Odczytuję lub zapisuję ustawienia rozmów i wiadomości.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @GetMapping("/settings")
    public Object settings(Authentication a) {
        return service.settings(a);
    }

    /**
     * Odczytuję lub zapisuję ustawienia rozmów i wiadomości.
     * @param a bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane operacji opisane przez typ Settings ({@code Settings})
     * Nie zwracam wartości.
     */
    @PostMapping("/settings")
    public void settings(Authentication a, @Valid @RequestBody Settings input) {
        service.settings(
            a,
            input.retentionDays(),
            input.expectedVersion(),
            Boolean.TRUE.equals(input.acknowledgeShorterRetention())
        );
    }
}
