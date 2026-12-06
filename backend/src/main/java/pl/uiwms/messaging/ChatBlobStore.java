package pl.uiwms.messaging;

import java.util.*;
import java.sql.Types;
import org.springframework.jdbc.core.CallableStatementCallback;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ChatBlobStore {
    private final JdbcTemplate jdbc;
    private final ChatFiles files;
    private final TransactionTemplate transactions;

    public ChatBlobStore(JdbcTemplate jdbc,ChatFiles files,PlatformTransactionManager manager){
        this.jdbc=jdbc;this.files=files;this.transactions=new TransactionTemplate(manager);
    }
    private boolean lock(String resource,int timeout){
        Integer result=jdbc.execute(connection->{
            var call=connection.prepareCall("{? = call sys.sp_getapplock(?, ?, ?, ?)}");
            call.registerOutParameter(1,Types.INTEGER);
            call.setString(2,"uiwms-chat:"+resource);call.setString(3,"Exclusive");
            call.setString(4,"Transaction");call.setInt(5,timeout);
            return call;
        },(CallableStatementCallback<Integer>)call->{call.execute();return call.getInt(1);});
        if(result==null||result<0)org.slf4j.LoggerFactory.getLogger(getClass()).debug("Chat file lock was not granted: timeout={}, result={}",timeout,result);
        if(result==null||result < -1)throw busy();
        return result>=0;
    }
    private String key(String hash,long size){return "content:"+hash.toLowerCase(Locale.ROOT)+":"+size;}
    public ChatFiles.Stored stage(MultipartFile upload){
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("A chat upload requires a transaction");
        UUID id=UUID.randomUUID();
        if(!lock("file:"+id,10000))throw busy();
        return files.save(upload,id);
    }
    private ResponseStatusException busy(){return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Załącznik jest przetwarzany. Ponów wysyłanie.");}

    public List<ChatFiles.Stored> resolve(List<ChatFiles.Stored> staged){
        // Take all content locks in the same order, even for reversed multi-file uploads.
        var keys=new TreeSet<String>();
        for(var file:staged)keys.add(key(file.sha256(),file.size()));
        for(String key:keys)if(!lock(key,10000))throw busy();
        var result=new ArrayList<ChatFiles.Stored>();
        for(var incoming:staged){
            var canonical=jdbc.queryForList("SELECT f.blob_id,b.sha256,b.byte_size FROM messaging.file_contents f JOIN messaging.file_blobs b ON b.id=f.blob_id WHERE f.sha256=? AND f.byte_size=?",incoming.sha256(),incoming.size());
            UUID chosen=null;
            if(!canonical.isEmpty()){
                var metadata=canonical.getFirst();
                chosen=UUID.fromString(metadata.get("blob_id").toString());
                if(!incoming.sha256().equalsIgnoreCase((String)metadata.get("sha256"))||incoming.size()!=((Number)metadata.get("byte_size")).longValue()||!files.sameContent(incoming,chosen)){
                    pl.uiwms.securityevents.SecurityEventContext.mark(pl.uiwms.securityevents.SecurityEventType.FILE_INTEGRITY_FAILURE,pl.uiwms.securityevents.SecurityReason.STORED_CONTENT_MISMATCH);
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Zawartość zapisanego załącznika nie zgadza się z metadanymi. Wymaga sprawdzenia przez administratora.");
                }
            }else{
                // Older duplicates are not blindly merged by a SQL-only migration.
                for(String candidate:jdbc.queryForList("SELECT CONVERT(varchar(36),id) FROM messaging.file_blobs WHERE sha256=? AND byte_size=? ORDER BY created_at,id",String.class,incoming.sha256(),incoming.size())){
                    UUID id=UUID.fromString(candidate);
                    if(files.sameContent(incoming,id)){chosen=id;break;}
                }
                if(chosen==null){
                    chosen=incoming.id();
                    jdbc.update("INSERT messaging.file_blobs(id,byte_size,sha256) VALUES(?,?,?)",chosen.toString(),incoming.size(),incoming.sha256());
                }
                jdbc.update("INSERT messaging.file_contents(sha256,byte_size,blob_id) VALUES(?,?,?)",incoming.sha256(),incoming.size(),chosen.toString());
            }
            if(!chosen.equals(incoming.id()))files.delete(incoming.id());
            result.add(new ChatFiles.Stored(chosen,incoming.filename(),incoming.size(),incoming.sha256()));
        }
        return result;
    }

    private void beginDatabaseTransaction(){
        // SQL Server starts the physical JDBC transaction lazily. A table read must
        // precede the first sp_getapplock RPC, which cannot start that transaction.
        jdbc.queryForObject("SELECT id FROM messaging.settings WHERE id=1",Integer.class);
    }
    public void collect(){
        var candidates=jdbc.queryForList("SELECT TOP(100) CONVERT(varchar(36),b.id) AS id,b.sha256,b.byte_size FROM messaging.file_blobs b WHERE NOT EXISTS(SELECT 1 FROM messaging.attachments a WHERE a.blob_id=b.id) ORDER BY b.created_at,b.id");
        for(var candidate:candidates)transactions.executeWithoutResult(status->{
            beginDatabaseTransaction();
            if(!lock(key((String)candidate.get("sha256"),((Number)candidate.get("byte_size")).longValue()),0))return;
            String id=(String)candidate.get("id");
            // Recheck under the same content lock used by uploads. The FK is a final guard.
            var removed=jdbc.queryForList("DELETE messaging.file_blobs OUTPUT CONVERT(varchar(36),DELETED.id) WHERE id=? AND NOT EXISTS(SELECT 1 FROM messaging.attachments WHERE blob_id=?)",String.class,id,id);
            if(!removed.isEmpty())TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                @Override public void afterCommit(){files.delete(UUID.fromString(id));}
            });
        });
        for(UUID id:files.oldFiles())transactions.executeWithoutResult(status->{
            beginDatabaseTransaction();
            // Also protect old staged files if an upload transaction is still alive.
            if(!lock("file:"+id,0))return;
            if(jdbc.queryForObject("SELECT COUNT(*) FROM messaging.file_blobs WITH(UPDLOCK,HOLDLOCK) WHERE id=?",Integer.class,id.toString())==0)
                files.delete(id);
        });
    }
}
