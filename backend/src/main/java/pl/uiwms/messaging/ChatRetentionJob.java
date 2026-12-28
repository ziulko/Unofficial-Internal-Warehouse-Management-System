package pl.uiwms.messaging;

import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.*;

@Configuration
@EnableScheduling
public class ChatRetentionJob {

    private final ChatService service;

    /**
     * Przygotowuję obiekt ChatRetentionJob z przekazanych danych i zależności.
     * @param service serwis realizujący operację biznesową ({@code ChatService})
     */
    public ChatRetentionJob(ChatService service) {
        this.service = service;
    }

    /**
     * Uruchamiam retencję wiadomości i sprzątanie plików; po błędzie zapisuję ostrzeżenie, a kolejną próbę podejmie harmonogram.
     * Nie zwracam wartości.
     */
    @Scheduled(
        fixedDelayString = "${app.chat.cleanup-delay-ms:600000}",
        initialDelayString = "${app.chat.cleanup-initial-delay-ms:60000}"
    )
    public void cleanup() {
        try {
            int count = service.cleanup();
            service.collectFiles();
            if (count > 0) {
                LoggerFactory.getLogger(getClass()).info(
                    "Chat retention removed {} expired messages",
                    count
                );
            }
        } catch (Exception ex) {
            LoggerFactory.getLogger(getClass()).warn(
                "Chat retention will retry: {}",
                ex.getClass().getSimpleName()
            );
        }
    }
}
