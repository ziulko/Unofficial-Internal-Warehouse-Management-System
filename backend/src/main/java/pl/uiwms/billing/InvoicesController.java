package pl.uiwms.billing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@RestController
@RequestMapping("/api/v1/invoices")
public class InvoicesController {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final InvoicePdf pdf;

    /**
     * Przygotowuję obiekt InvoicesController z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param pdf dokument PDF ({@code InvoicePdf})
     */
    public InvoicesController(JdbcTemplate jdbc, CurrentAccess access, InvoicePdf pdf) {
        this.jdbc = jdbc;
        this.access = access;
        this.pdf = pdf;
    }

    /**
     * Sprawdzam możliwość operacji na danych faktur PDF.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param dept identyfikator lub dane działu ({@code long})
     * @param permission kod sprawdzanego uprawnienia ({@code String})
     * @return true, jeśli konto ma wskazane prawo i jest administratorem, właścicielem albo aktualnym członkiem działu
     */
    private boolean allowed(CurrentAccess.SessionUser user, long dept, String permission) {
        return (
            Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT iam.has_permission(?,?,?)",
                    Boolean.class,
                    user.id(),
                    permission,
                    dept
                )
            ) &&
            (Set.of("ADMIN", "OWNER").contains(user.role()) ||
                (user.employeeId() != null &&
                    Boolean.TRUE.equals(
                        jdbc.queryForObject(
                            "SELECT org.is_current_member(?,?)",
                            Boolean.class,
                            user.employeeId(),
                            dept
                        )
                    )))
        );
    }

    /**
     * Odczytuję działy dostępne do wskazanej operacji.
     * Zapytania obejmują tabele: org.departments.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return kolekcja wyników dotyczących faktur PDF
     */
    private List<Map<String, Object>> departments(CurrentAccess.SessionUser user) {
        return jdbc
            .queryForList("SELECT id,name FROM org.departments WHERE is_active=1 ORDER BY name")
            .stream()
            .filter(d -> allowed(user, ((Number) d.get("id")).longValue(), "invoices.read"))
            .map(d -> {
                d.put(
                    "canUpload",
                    allowed(user, ((Number) d.get("id")).longValue(), "invoices.manage")
                );
                return d;
            })
            .toList();
    }

    /**
     * Wymagam dostępu do faktur PDF.
     * @param allowed warunek dostępu; false powoduje odmowę HTTP 403 ({@code boolean})
     * Nie zwracam wartości.
     */
    private void require(boolean allowed) {
        if (!allowed) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Brak uprawnień do faktur tego działu."
            );
        }
    }

    /**
     * Przygotowuję słowniki, uprawnienia i dane początkowe widoku.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji faktur PDF przeznaczone do odpowiedzi API
     */
    @GetMapping("/context")
    public Object context(Authentication auth) {
        return Map.of("departments", departments(access.user(auth)), "maxBytes", InvoicePdf.MAX);
    }

    /**
     * Odczytuję listę faktur PDF.
     * Zapytania obejmują tabele: billing.invoice_documents, iam.users.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param departmentId identyfikator działu ({@code long})
     * @param q tekst wyszukiwania ({@code String})
     * @param page numer strony wyników ({@code int})
     * @return kolekcja wyników dotyczących faktur PDF
     */
    @GetMapping
    public Object list(
        Authentication auth,
        @RequestParam long departmentId,
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "0") int page
    ) {
        var user = access.user(auth);
        require(allowed(user, departmentId, "invoices.read"));
        if (q.length() > 100 || page < 0 || page > 1000000) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Nieprawidłowe wyszukiwanie."
            );
        }
        String term =
            "%" +
            q.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") +
            "%";
        String where =
            " FROM billing.invoice_documents d JOIN iam.users u ON u.id=d.uploaded_by WHERE d.department_id=? AND(d.title LIKE ? ESCAPE '~' OR d.original_filename LIKE ? ESCAPE '~')";
        return Map.of(
            "total",
            jdbc.queryForObject(
                "SELECT COUNT_BIG(*)" + where,
                Long.class,
                departmentId,
                term,
                term
            ),
            "items",
            jdbc.queryForList(
                "SELECT d.id,d.title,d.original_filename AS filename,d.byte_size AS size,d.page_count AS pages,d.uploaded_at AS uploadedAt,u.display_name AS uploadedBy" +
                    where +
                    " ORDER BY d.id DESC OFFSET ? ROWS FETCH NEXT 20 ROWS ONLY",
                departmentId,
                term,
                term,
                page * 20
            )
        );
    }

    /**
     * Sprawdzam przesłany plik i zapisuję go z metadanymi wymaganymi przez moduł.
     * Zapytania obejmują tabele: org.departments, billing.invoice_documents.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param departmentId identyfikator działu ({@code long})
     * @param requestId identyfikator żądania używany przy kontroli ponowień ({@code UUID})
     * @param title tytuł elementu ({@code String})
     * @param file przesyłany lub odczytywany plik ({@code MultipartFile})
     * @return dane operacji faktur PDF przeznaczone do odpowiedzi API
     */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public Object upload(
        Authentication auth,
        @RequestParam long departmentId,
        @RequestParam UUID requestId,
        @RequestParam String title,
        @RequestPart("file") MultipartFile file
    ) throws IOException {
        var user = access.user(auth);
        require(
            allowed(user, departmentId, "invoices.read") &&
                allowed(user, departmentId, "invoices.manage")
        );
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",
                Integer.class,
                departmentId
            ) != 1
        ) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Wybierz aktywny dział.");
        }
        title = title.strip();
        if (title.isEmpty() || title.length() > 200) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Podaj opis faktury, maksymalnie 200 znaków."
            );
        }
        if (file.getSize() > InvoicePdf.MAX) {
            throw new ResponseStatusException(
                HttpStatus.PAYLOAD_TOO_LARGE,
                "Faktura PDF może mieć najwyżej 10 MB."
            );
        }
        byte[] bytes = file.getBytes();
        var valid = pdf.validate(file.getOriginalFilename(), bytes);
        String filename = file.getOriginalFilename().replaceAll("[\\\\/\\p{Cntrl}]", "_").strip();
        if (filename.length() > 180) {
            filename = filename.substring(0, 176) + ".pdf";
        }
        var old = jdbc.queryForList(
            "SELECT id,department_id,uploaded_by,title,sha256 FROM billing.invoice_documents WITH(UPDLOCK,HOLDLOCK) WHERE request_id=?",
            requestId.toString()
        );
        if (!old.isEmpty()) {
            var r = old.getFirst();
            if (
                !Objects.equals(r.get("department_id"), departmentId) ||
                !Objects.equals(r.get("uploaded_by"), user.id()) ||
                !r.get("sha256").equals(valid.sha256()) ||
                !r.get("title").equals(title)
            ) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Identyfikator wysłania został użyty dla innego dokumentu."
                );
            }
            return Map.of("id", r.get("id"));
        }
        if (
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM billing.invoice_documents WHERE department_id=? AND sha256=?",
                Integer.class,
                departmentId,
                valid.sha256()
            ) > 0
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Ten plik PDF jest już zapisany w tym dziale."
            );
        }
        long id = jdbc.queryForObject(
            "INSERT billing.invoice_documents(department_id,request_id,uploaded_by,title,original_filename,content,byte_size,sha256,page_count) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?,?,?,?)",
            Long.class,
            departmentId,
            requestId.toString(),
            user.id(),
            title,
            filename,
            bytes,
            bytes.length,
            valid.sha256(),
            valid.pages()
        );
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'invoice.document.upload','invoice_document',?,?)",
            user.id(),
            Long.toString(id),
            "{\"departmentId\":" +
                departmentId +
                ",\"sha256\":\"" +
                valid.sha256() +
                "\",\"pages\":" +
                valid.pages() +
                "}"
        );
        return Map.of("id", id);
    }

    /**
     * Odczytuję zawartość wskazanego dokumentu po sprawdzeniu dostępu.
     * Zapytania obejmują tabele: billing.invoice_documents.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją faktur PDF ({@code long})
     * @param download flaga wyboru pobrania pliku ({@code boolean})
     * @return odpowiedź HTTP z zawartością i nagłówkami zasobu
     */
    @GetMapping("/{id}/pdf")
    public ResponseEntity<byte[]> content(
        Authentication auth,
        @PathVariable long id,
        @RequestParam(defaultValue = "false") boolean download
    ) {
        var user = access.user(auth);
        var metadata = jdbc.queryForList(
            "SELECT department_id,original_filename FROM billing.invoice_documents WHERE id=?",
            id
        );
        if (metadata.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var m = metadata.getFirst();
        require(allowed(user, ((Number) m.get("department_id")).longValue(), "invoices.read"));
        var r = jdbc
            .queryForList("SELECT content,sha256 FROM billing.invoice_documents WHERE id=?", id)
            .getFirst();
        byte[] bytes = (byte[]) r.get("content");
        try {
            if (
                !HexFormat.of()
                    .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes))
                    .equals(r.get("sha256"))
            ) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Nie zgadza się suma kontrolna dokumentu."
                );
            }
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
        return ResponseEntity.ok()
            .contentType(MediaType.APPLICATION_PDF)
            .cacheControl(CacheControl.noStore())
            .header("X-Content-Type-Options", "nosniff")
            .header(
                "Content-Security-Policy",
                "default-src 'none'; frame-ancestors 'self'; sandbox allow-same-origin"
            )
            .header(
                HttpHeaders.CONTENT_DISPOSITION,
                (download ? ContentDisposition.attachment() : ContentDisposition.inline())
                    .filename((String) m.get("original_filename"), StandardCharsets.UTF_8)
                    .build()
                    .toString()
            )
            .body(bytes);
    }
}
