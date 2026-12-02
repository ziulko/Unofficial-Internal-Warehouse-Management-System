package pl.uiwms.messaging;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Component
public class ChatFiles {
    public static final long MAX=10L*1024*1024;
    public record Stored(UUID id,String filename,long size,String sha256){}
    private final Path root;
    public ChatFiles(@Value("${app.chat.upload-dir:.local/uploads/chat}") String directory)throws IOException{root=Path.of(directory).toAbsolutePath().normalize();Files.createDirectories(root);}
    public Path path(UUID id){return root.resolve(id.toString()).normalize();}
    public Stored save(MultipartFile file){if(file.isEmpty()||file.getSize()>MAX)throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,"Plik musi mieć od 1 bajta do 10 MB.");
        UUID id=UUID.randomUUID();Path target=path(id);try{
            MessageDigest digest=MessageDigest.getInstance("SHA-256");long size=0;try(InputStream in=file.getInputStream();OutputStream out=Files.newOutputStream(target,StandardOpenOption.CREATE_NEW)){byte[] buffer=new byte[16384];int n;while((n=in.read(buffer))!=-1){size+=n;if(size>MAX)throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,"Załącznik przekracza 10 MB.");digest.update(buffer,0,n);out.write(buffer,0,n);}}
            String name=Optional.ofNullable(file.getOriginalFilename()).orElse("plik").replaceAll("[\\\\/\\p{Cntrl}]","_").strip();if(name.isBlank())name="plik";if(name.length()>180)name=name.substring(0,180);
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCompletion(int status){if(status!=STATUS_COMMITTED)delete(id);}});
            return new Stored(id,name,size,HexFormat.of().formatHex(digest.digest()));
        }catch(ResponseStatusException ex){delete(id);throw ex;}catch(IOException|NoSuchAlgorithmException ex){delete(id);throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Nie udało się zapisać pliku. Ponów wysyłanie.");}
    }
    public boolean delete(UUID id){try{Files.deleteIfExists(path(id));return true;}catch(IOException ex){return false;}}
    public List<UUID> oldFiles(){var result=new ArrayList<UUID>();try(var files=Files.list(root)){files.filter(p->{try{return Files.getLastModifiedTime(p).toInstant().isBefore(Instant.now().minus(Duration.ofDays(1)));}catch(IOException ex){return false;}}).forEach(p->{try{result.add(UUID.fromString(p.getFileName().toString()));}catch(IllegalArgumentException ignored){}});}catch(IOException ignored){}return result;}
}
