package pl.uiwms.billing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import org.apache.pdfbox.cos.*;
import org.apache.pdfbox.io.RandomAccessReadBuffer;
import org.apache.pdfbox.pdfparser.PDFParser;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class InvoicePdf {

    public static final int MAX = 10 * 1024 * 1024;

    public record Validated(int pages, String sha256) {}

    /**
     * Obsługuję niepoprawne dane żądania i przygotowuję informację o błędzie.
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException invalid() {
        return new ResponseStatusException(
            HttpStatus.BAD_REQUEST,
            "Wybierz prawidłowy PDF (1–100 stron), bez hasła, skryptów i osadzonych plików."
        );
    }

    /**
     * Sprawdzam poprawność faktur PDF.
     * @param filename nazwa pliku ({@code String})
     * @param content zawartość dokumentu ({@code byte[]})
     * @return wynik operacji w postaci Validated
     */
    public Validated validate(String filename, byte[] content) {
        if (content.length == 0 || content.length > MAX) {
            throw new ResponseStatusException(
                HttpStatus.PAYLOAD_TOO_LARGE,
                "Faktura PDF może mieć najwyżej 10 MB."
            );
        }
        if (
            filename == null ||
            !filename.toLowerCase(Locale.ROOT).endsWith(".pdf") ||
            content.length < 16 ||
            !new String(content, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-") ||
            !new String(
                content,
                Math.max(0, content.length - 1024),
                Math.min(1024, content.length),
                StandardCharsets.ISO_8859_1
            )
                .stripTrailing()
                .endsWith("%%EOF")
        ) {
            throw invalid();
        }
        try (var input = new RandomAccessReadBuffer(content)) {
            var parser = new PDFParser(input);
            try (var document = parser.parse(false)) {
                int pages = document.getNumberOfPages();
                if (document.isEncrypted() || pages < 1 || pages > 100) {
                    throw invalid();
                }
                // Visit the actual PDF object graph, including nested page actions and attachments, without executing it.
                inspect(
                    document.getDocument().getTrailer(),
                    Collections.newSetFromMap(new IdentityHashMap<>()),
                    0
                );
                for (var page : document.getPages()) {
                    var box = page.getMediaBox();
                    if (
                        !Float.isFinite(box.getWidth()) ||
                        !Float.isFinite(box.getHeight()) ||
                        box.getWidth() <= 0 ||
                        box.getHeight() <= 0
                    ) {
                        throw invalid();
                    }
                }
                return new Validated(
                    pages,
                    HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content))
                );
            }
        } catch (IOException | NoSuchAlgorithmException | IllegalArgumentException ex) {
            throw invalid();
        }
    }

    /**
     * Sprawdzam strukturę PDF, rozmiar i niedozwolone elementy dokumentu oraz obliczam metadane pliku.
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code COSBase})
     * @param seen zbiór wcześniej odwiedzonych elementów ({@code Set<COSBase>})
     * @param depth bieżący poziom zagnieżdżenia ({@code int})
     * @return sprawdzone metadane PDF, w tym rozmiar i suma kontrolna
     */
    private void inspect(COSBase value, Set<COSBase> seen, int depth) {
        if (depth > 200) {
            throw invalid();
        }
        if (value == null || !seen.add(value)) {
            return;
        }
        if (seen.size() > 100000) {
            throw invalid();
        }
        if (value instanceof COSObject object) {
            inspect(object.getObject(), seen, depth + 1);
            return;
        }
        if (value instanceof COSArray array) {
            for (var item : array) {
                inspect(item, seen, depth + 1);
            }
            return;
        }
        if (value instanceof COSDictionary dictionary) {
            for (String key : List.of(
                "JS",
                "JavaScript",
                "EmbeddedFiles",
                "EF",
                "XFA",
                "RichMediaContent"
            )) {
                if (dictionary.containsKey(COSName.getPDFName(key))) {
                    throw invalid();
                }
            }
            String action = dictionary.getNameAsString(COSName.S);
            if (
                action != null &&
                Set.of(
                    "JavaScript",
                    "Launch",
                    "SubmitForm",
                    "ImportData",
                    "GoToR",
                    "GoToE"
                ).contains(action)
            ) {
                throw invalid();
            }
            for (var entry : dictionary.entrySet()) {
                inspect(entry.getValue(), seen, depth + 1);
            }
        }
    }
}
