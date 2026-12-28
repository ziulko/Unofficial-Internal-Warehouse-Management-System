package pl.uiwms.billing;

import static org.junit.jupiter.api.Assertions.*;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.encryption.*;
import org.apache.pdfbox.pdmodel.interactive.action.PDActionJavaScript;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class InvoicePdfTest {

    private final InvoicePdf validator = new InvoicePdf();

    /**
     * Tworzę testowy dokument PDF o wskazanej zawartości.
     * @param encrypted true włącza ochronę hasłem tworzonego testowego PDF ({@code boolean})
     * @param script true dodaje do PDF akcję JavaScript uruchamianą przy otwarciu ({@code boolean})
     * @return bajty danych lub wersji przygotowanej przez metodę
     */
    private byte[] document(boolean encrypted, boolean script) throws IOException {
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            pdf.addPage(new PDPage());
            if (script) {
                var action = new PDActionJavaScript("app.alert('blocked')");
                pdf.getDocumentCatalog().setOpenAction(action);
            }
            if (encrypted) {
                pdf.protect(
                    new StandardProtectionPolicy(
                        "owner-secret",
                        "user-secret",
                        new AccessPermission()
                    )
                );
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }

    /**
     * Sprawdzam przyjęcie poprawnego PDF i wyliczenie sumy kontrolnej.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void acceptsRealDocumentAndComputesDigest() throws Exception {
        var data = document(false, false);
        var valid = validator.validate("faktura.PDF", data);
        assertEquals(1, valid.pages());
        assertEquals(64, valid.sha256().length());
        assertEquals(valid, validator.validate("inna.pdf", data));
    }

    /**
     * Sprawdzam odrzucenie fałszywego rozszerzenia, typu MIME i uszkodzonej struktury PDF.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void rejectsExtensionMimeSpoofAndBrokenStructure() throws Exception {
        var real = document(false, false);
        assertThrows(ResponseStatusException.class, () -> validator.validate("invoice.html", real));
        assertThrows(ResponseStatusException.class, () ->
            validator.validate(
                "invoice.pdf",
                "%PDF-1.7\nthis is not a PDF\n%%EOF".getBytes(StandardCharsets.US_ASCII)
            )
        );
        assertThrows(ResponseStatusException.class, () ->
            validator.validate("invoice.pdf", Arrays.copyOf(real, real.length / 2))
        );
    }

    /**
     * Sprawdzam odrzucenie zaszyfrowanego PDF i dokumentu zawierającego skrypty.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void rejectsEncryptionAndScripts() throws Exception {
        var locked = document(true, false);
        var active = document(false, true);
        assertThrows(ResponseStatusException.class, () -> validator.validate("locked.pdf", locked));
        assertThrows(ResponseStatusException.class, () -> validator.validate("script.pdf", active));
    }

    /**
     * Sprawdzam odrzucenie pustych i zbyt dużych plików.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void rejectsEmptyAndOversized() {
        assertThrows(ResponseStatusException.class, () ->
            validator.validate("empty.pdf", new byte[0])
        );
        assertThrows(ResponseStatusException.class, () ->
            validator.validate("large.pdf", new byte[InvoicePdf.MAX + 1])
        );
    }
}
