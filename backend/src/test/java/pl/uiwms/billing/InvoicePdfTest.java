package pl.uiwms.billing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.encryption.*;
import org.apache.pdfbox.pdmodel.interactive.action.PDActionJavaScript;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class InvoicePdfTest {
 private final InvoicePdf validator=new InvoicePdf();
 private byte[] document(boolean encrypted,boolean script)throws IOException{try(var pdf=new PDDocument();var out=new ByteArrayOutputStream()){pdf.addPage(new PDPage());if(script){var action=new PDActionJavaScript("app.alert('blocked')");pdf.getDocumentCatalog().setOpenAction(action);}if(encrypted)pdf.protect(new StandardProtectionPolicy("owner-secret","user-secret",new AccessPermission()));pdf.save(out);return out.toByteArray();}}
 @Test void acceptsRealDocumentAndComputesDigest()throws Exception{var data=document(false,false);var valid=validator.validate("faktura.PDF",data);assertEquals(1,valid.pages());assertEquals(64,valid.sha256().length());assertEquals(valid,validator.validate("inna.pdf",data));}
 @Test void rejectsExtensionMimeSpoofAndBrokenStructure()throws Exception{var real=document(false,false);assertThrows(ResponseStatusException.class,()->validator.validate("invoice.html",real));assertThrows(ResponseStatusException.class,()->validator.validate("invoice.pdf","%PDF-1.7\nthis is not a PDF\n%%EOF".getBytes(StandardCharsets.US_ASCII)));assertThrows(ResponseStatusException.class,()->validator.validate("invoice.pdf",Arrays.copyOf(real,real.length/2)));}
 @Test void rejectsEncryptionAndScripts()throws Exception{var locked=document(true,false);var active=document(false,true);assertThrows(ResponseStatusException.class,()->validator.validate("locked.pdf",locked));assertThrows(ResponseStatusException.class,()->validator.validate("script.pdf",active));}
 @Test void rejectsEmptyAndOversized(){assertThrows(ResponseStatusException.class,()->validator.validate("empty.pdf",new byte[0]));assertThrows(ResponseStatusException.class,()->validator.validate("large.pdf",new byte[InvoicePdf.MAX+1]));}
}
