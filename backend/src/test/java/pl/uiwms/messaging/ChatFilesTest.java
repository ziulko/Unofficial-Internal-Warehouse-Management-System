package pl.uiwms.messaging;

import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.*;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class ChatFilesTest {
    @TempDir Path directory;
    ChatFiles files;
    @BeforeEach void setup() throws Exception {
        files=new ChatFiles(directory.toString());
        TransactionSynchronizationManager.initSynchronization();
    }
    void finish(int outcome){
        for(var callback:TransactionSynchronizationManager.getSynchronizations())callback.afterCompletion(outcome);
        TransactionSynchronizationManager.clearSynchronization();
    }
    @AfterEach void cleanup(){if(TransactionSynchronizationManager.isSynchronizationActive())finish(TransactionSynchronization.STATUS_ROLLED_BACK);}
    ChatFiles.Stored save(String name,byte[] content){return files.save(new MockMultipartFile("files",name,"application/octet-stream",content),UUID.randomUUID());}
    @Test void verifiesBytesDespiteDifferentNamesAndMimeTypes() throws Exception {
        byte[] content=new byte[]{0,1,-1,42,0};
        var a=save("original.bin",content);
        var b=files.save(new MockMultipartFile("files","renamed.pdf","application/pdf",content),UUID.randomUUID());
        assertEquals(a.sha256(),b.sha256());assertEquals(5,a.size());
        assertTrue(files.sameContent(a,b.id()));assertEquals("renamed.pdf",b.filename());
    }
    @Test void sameNameAndSizeDoNotMeanSameContent(){
        var a=save("same.txt","ABC".getBytes(StandardCharsets.UTF_8));
        var b=save("same.txt","ABD".getBytes(StandardCharsets.UTF_8));
        assertNotEquals(a.sha256(),b.sha256());assertFalse(files.sameContent(a,b.id()));
    }
    @Test void rejectsForgedMetadataEvenWithMatchingClaimedHash() throws Exception {
        var incoming=save("file.bin",new byte[]{1,2,3});
        UUID forged=UUID.randomUUID();Files.write(files.path(forged),new byte[]{1,2,4});
        assertFalse(files.sameContent(incoming,forged));
        Files.write(files.path(forged),new byte[]{1,2});assertFalse(files.sameContent(incoming,forged));
        Files.delete(files.path(forged));assertFalse(files.sameContent(incoming,forged));
    }
    @Test void embeddedMetadataChangesAreDifferentFiles(){
        var a=save("photo.jpg","image-data;EXIF=one".getBytes(StandardCharsets.UTF_8));
        var b=save("photo.jpg","image-data;EXIF=two".getBytes(StandardCharsets.UTF_8));
        assertFalse(files.sameContent(a,b.id()));
    }
    @Test void cleansProvisionalFileOnRollbackButKeepsCommittedFile() {
        var a=save("rollback.bin",new byte[]{1});finish(TransactionSynchronization.STATUS_ROLLED_BACK);
        assertFalse(Files.exists(files.path(a.id())));
        TransactionSynchronizationManager.initSynchronization();
        var b=save("committed.bin",new byte[]{2});finish(TransactionSynchronization.STATUS_COMMITTED);
        assertTrue(Files.exists(files.path(b.id())));
    }
    @Test void rejectsDeclaredSizeDifferentFromReceivedBytes() throws Exception {
        UUID id=UUID.randomUUID();
        var forged=new MockMultipartFile("files","x.bin","application/octet-stream",new byte[]{1,2}){
            @Override public long getSize(){return 3;}
        };
        assertThrows(ResponseStatusException.class,()->files.save(forged,id));assertFalse(Files.exists(files.path(id)));
    }
    @Test void computesHashAndSanitizesName() throws Exception {
        byte[] content={3,4,5};var a=save("../folder\\name\n.bin",content);
        assertEquals(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content)),a.sha256());
        assertFalse(a.filename().matches("(?s).*[\\\\/\\p{Cntrl}].*"));
    }
}
