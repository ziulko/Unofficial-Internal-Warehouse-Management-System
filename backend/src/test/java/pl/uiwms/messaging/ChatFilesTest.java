package pl.uiwms.messaging;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.*;
import org.springframework.web.server.ResponseStatusException;

class ChatFilesTest {

    @TempDir
    Path directory;

    ChatFiles files;

    /**
     * Przygotowuję izolowane zależności i stan wymagany przez test.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @BeforeEach
    void setup() throws Exception {
        files = new ChatFiles(directory.toString());
        TransactionSynchronizationManager.initSynchronization();
    }

    /**
     * Kończę przetwarzanie operacji i zapisuję jej wynik.
     * @param outcome status zakończenia skanu ({@code int})
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    void finish(int outcome) {
        for (var callback : TransactionSynchronizationManager.getSynchronizations()) {
            callback.afterCompletion(outcome);
        }
        TransactionSynchronizationManager.clearSynchronization();
    }

    /**
     * Sprzątam zasoby należące do wykonywanej operacji lub testu.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @AfterEach
    void cleanup() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            finish(TransactionSynchronization.STATUS_ROLLED_BACK);
        }
    }

    /**
     * Zapisuję zmiany plików załączników.
     * @param name nazwa elementu ({@code String})
     * @param content zawartość dokumentu ({@code byte[]})
     * @return wynik operacji w postaci ChatFiles.Stored
     */
    ChatFiles.Stored save(String name, byte[] content) {
        return files.save(
            new MockMultipartFile("files", name, "application/octet-stream", content),
            UUID.randomUUID()
        );
    }

    /**
     * Sprawdzam porównanie bajtów plików mimo różnych nazw i deklaracji MIME.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void verifiesBytesDespiteDifferentNamesAndMimeTypes() throws Exception {
        byte[] content = new byte[] { 0, 1, -1, 42, 0 };
        var a = save("original.bin", content);
        var b = files.save(
            new MockMultipartFile("files", "renamed.pdf", "application/pdf", content),
            UUID.randomUUID()
        );
        assertEquals(a.sha256(), b.sha256());
        assertEquals(5, a.size());
        assertTrue(files.sameContent(a, b.id()));
        assertEquals("renamed.pdf", b.filename());
    }

    /**
     * Sprawdzam, że zgodna nazwa i rozmiar nie zastępują porównania zawartości plików.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void sameNameAndSizeDoNotMeanSameContent() {
        var a = save("same.txt", "ABC".getBytes(StandardCharsets.UTF_8));
        var b = save("same.txt", "ABD".getBytes(StandardCharsets.UTF_8));
        assertNotEquals(a.sha256(), b.sha256());
        assertFalse(files.sameContent(a, b.id()));
    }

    /**
     * Sprawdzam odrzucenie sfałszowanych metadanych mimo zgodnego deklarowanego hashu.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void rejectsForgedMetadataEvenWithMatchingClaimedHash() throws Exception {
        var incoming = save("file.bin", new byte[] { 1, 2, 3 });
        UUID forged = UUID.randomUUID();
        Files.write(files.path(forged), new byte[] { 1, 2, 4 });
        assertFalse(files.sameContent(incoming, forged));
        Files.write(files.path(forged), new byte[] { 1, 2 });
        assertFalse(files.sameContent(incoming, forged));
        Files.delete(files.path(forged));
        assertFalse(files.sameContent(incoming, forged));
    }

    /**
     * Sprawdzam, że zmiana metadanych wewnątrz pliku oznacza inną zawartość.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void embeddedMetadataChangesAreDifferentFiles() {
        var a = save("photo.jpg", "image-data;EXIF=one".getBytes(StandardCharsets.UTF_8));
        var b = save("photo.jpg", "image-data;EXIF=two".getBytes(StandardCharsets.UTF_8));
        assertFalse(files.sameContent(a, b.id()));
    }

    /**
     * Sprawdzam usunięcie pliku po wycofaniu transakcji i zachowanie go po zatwierdzeniu.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void cleansProvisionalFileOnRollbackButKeepsCommittedFile() {
        var a = save("rollback.bin", new byte[] { 1 });
        finish(TransactionSynchronization.STATUS_ROLLED_BACK);
        assertFalse(Files.exists(files.path(a.id())));
        TransactionSynchronizationManager.initSynchronization();
        var b = save("committed.bin", new byte[] { 2 });
        finish(TransactionSynchronization.STATUS_COMMITTED);
        assertTrue(Files.exists(files.path(b.id())));
    }

    /**
     * Sprawdzam odrzucenie rozmiaru niezgodnego z odebranymi bajtami.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void rejectsDeclaredSizeDifferentFromReceivedBytes() throws Exception {
        UUID id = UUID.randomUUID();
        var forged = new MockMultipartFile(
            "files",
            "x.bin",
            "application/octet-stream",
            new byte[] { 1, 2 }
        ) {
            /**
             * Odczytuję aktualną liczbę elementów kolejki.
             * @return liczba lub identyfikator ustalony przez metodę
             */
            @Override
            public long getSize() {
                return 3;
            }
        };
        assertThrows(ResponseStatusException.class, () -> files.save(forged, id));
        assertFalse(Files.exists(files.path(id)));
    }

    /**
     * Sprawdzam obliczenie hashu i oczyszczenie nazwy załącznika.
     * Nie zwracam wartości; nieudana asercja kończy test błędem.
     */
    @Test
    void computesHashAndSanitizesName() throws Exception {
        byte[] content = { 3, 4, 5 };
        var a = save("../folder\\name\n.bin", content);
        assertEquals(
            HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content)),
            a.sha256()
        );
        assertFalse(a.filename().matches("(?s).*[\\\\/\\p{Cntrl}].*"));
    }
}
