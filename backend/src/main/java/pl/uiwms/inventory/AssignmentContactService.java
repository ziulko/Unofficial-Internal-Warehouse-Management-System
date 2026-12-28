package pl.uiwms.inventory;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;
import pl.uiwms.messaging.ChatService;
import tools.jackson.databind.ObjectMapper;

@Service
public class AssignmentContactService {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final InventoryController inventory;
    private final ChatService chat;
    private final ObjectMapper json = new ObjectMapper();

    /**
     * Przygotowuję obiekt AssignmentContactService z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param inventory serwis operacji magazynowych i kontroli lokalizacji ({@code InventoryController})
     * @param chat serwis tworzenia rozmów i zapisu wiadomości ({@code ChatService})
     */
    public AssignmentContactService(
        JdbcTemplate jdbc,
        CurrentAccess access,
        InventoryController inventory,
        ChatService chat
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.inventory = inventory;
        this.chat = chat;
    }

    /**
     * Wysyłam przypomnienie do jedynego aktywnego konta pracownika: powiadomienie albo wiadomość prywatną z listą jego niezwróconych narzędzi z sektora danego wydania.
     * Zapytania obejmują tabele: inventory.asset_assignments, inventory.assets, inventory.issue_document_assets, inventory.issue_documents oraz powiązane dane.
     * Zmiany wykonuję w transakcji.
     * Przed operacją sprawdzam wymagany zakres dostępu.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją przypomnień o wydanych narzędziach ({@code long})
     * @param requestId identyfikator żądania używany przy kontroli ponowień ({@code UUID})
     * @param message true wybiera wiadomość prywatną, false powiadomienie ({@code boolean})
     * @return mapa z channelId rozmowy albo id powiadomienia; requestId chroni przed ponownym wysłaniem tej samej operacji
     */
    @Transactional
    public Object send(Authentication auth, long id, UUID requestId, boolean message) {
        var sender = access.user(auth);
        var rows = jdbc.queryForList(
            "SELECT aa.employee_id,COALESCE(d.location_id,a.location_id) AS sourceLocation FROM inventory.asset_assignments aa JOIN inventory.assets a ON a.id=aa.asset_id LEFT JOIN inventory.issue_document_assets da ON da.assignment_id=aa.id LEFT JOIN inventory.issue_documents d ON d.id=da.document_id WHERE aa.id=?",
            id
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var row = rows.getFirst();
        long location = ((Number) row.get("sourceLocation")).longValue();
        inventory.authorizeLocation(auth, location, "warehouse.read");
        var targets = jdbc.queryForList(
            "SELECT id FROM iam.users WHERE employee_id=? AND is_enabled=1 AND is_chat_echo=0",
            Long.class,
            row.get("employee_id")
        );
        if (targets.size() != 1) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Pracownik nie ma jednego aktywnego konta do kontaktu."
            );
        }
        long target = targets.getFirst();
        // The same ordered locks as private chat creation; serialize retries for the recipient.
        for (long user : new TreeSet<Long>(List.of(sender.id(), target))) {
            jdbc.queryForList("SELECT id FROM iam.users WITH(UPDLOCK,HOLDLOCK) WHERE id=?", user);
        }
        if (!message) {
            var old = jdbc.queryForList(
                "SELECT id,assignment_id FROM workspace.notifications WHERE created_by=? AND request_id=?",
                sender.id(),
                requestId.toString()
            );
            if (!old.isEmpty()) {
                if (((Number) old.getFirst().get("assignment_id")).longValue() != id) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT);
                }
                return Map.of("id", old.getFirst().get("id"));
            }
        } else {
            var old = jdbc.queryForList(
                "SELECT channel_id,body,tool_reminder_json FROM messaging.messages WHERE sender_id=? AND client_nonce=?",
                sender.id(),
                requestId.toString()
            );
            if (!old.isEmpty()) {
                if (
                    !old.getFirst().get("body").equals(body(id)) ||
                    old.getFirst().get("tool_reminder_json") == null
                ) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT);
                }
                return Map.of("channelId", old.getFirst().get("channel_id"));
            }
        }
        var tools = jdbc.queryForList(
            """
            SELECT aa.id AS assignmentId,a.id AS assetId,a.asset_tag AS tag,a.serial_number AS serialNumber,p.name,p.sku,CONVERT(varchar(33),aa.issued_at,126)+'Z' AS issuedAt,
             (SELECT k.name,k.issued_quantity AS quantity,k.serial_number AS serialNumber FROM inventory.assignment_kit_items k WHERE k.assignment_id=aa.id AND k.issued_quantity>0 ORDER BY k.item_id FOR JSON PATH) AS kitJson
            FROM inventory.asset_assignments aa JOIN inventory.assets a ON a.id=aa.asset_id JOIN inventory.products p ON p.id=a.product_id
            LEFT JOIN inventory.issue_document_assets da ON da.assignment_id=aa.id LEFT JOIN inventory.issue_documents d ON d.id=da.document_id
            WHERE aa.employee_id=? AND aa.returned_at IS NULL AND COALESCE(d.location_id,a.location_id)=? ORDER BY aa.issued_at,aa.id
            """,
            row.get("employee_id"),
            location
        );
        if (tools.stream().noneMatch(t -> ((Number) t.get("assignmentId")).longValue() == id)) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "To narzędzie zostało już zwrócone. Odśwież wykaz."
            );
        }
        if (tools.size() > 200) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Lista przekracza 200 urządzeń. Skontaktuj się z administratorem."
            );
        }
        if (!message) {
            long notification = jdbc.queryForObject(
                "INSERT workspace.notifications(created_by,title,body,request_id,assignment_id) OUTPUT INSERTED.id VALUES(?,N'Niezwrócone narzędzia',?,?,?)",
                Long.class,
                sender.id(),
                "Masz niezwrócone narzędzia. Sprawdź swój profil, aby zobaczyć listę i szczegóły. W razie pytań skontaktuj się z nadawcą lub pracownikiem magazynu.",
                requestId.toString(),
                id
            );
            jdbc.update(
                "INSERT workspace.notification_recipients(notification_id,user_id) VALUES(?,?)",
                notification,
                target
            );
            return Map.of("id", notification);
        }
        long channel = chat.direct(auth, target);
        var sent = chat.send(auth, channel, body(id), requestId, List.of());
        try {
            jdbc.update(
                "UPDATE messaging.messages SET tool_reminder_json=? WHERE id=?",
                json.writeValueAsString(tools),
                sent.get("id")
            );
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        return Map.of("channelId", channel);
    }

    /**
     * Przygotowuję treść żądania przypomnień o wydanych narzędziach.
     * @param id identyfikator zasobu objętego operacją przypomnień o wydanych narzędziach ({@code long})
     * @return tekst ustalony przez metodę dla przypomnień o wydanych narzędziach
     */
    private String body(long id) {
        return (
            "Przypomnienie o wydanych narzędziach (wydanie #" +
            id +
            "). Poniżej znajduje się lista niezwróconych urządzeń z tego sektora magazynu, aktualna w chwili wysłania. Sprawdź szczegóły w swoim profilu. W sprawie zwrotu lub wyjaśnienia braków skontaktuj się ze mną — nadawcą tej wiadomości — albo z pracownikiem magazynu."
        );
    }

    /**
     * Rezerwuję punkt integracji poczty; ta metoda nie wysyła jeszcze wiadomości.
     * @param assignmentId identyfikator przypisania ({@code long})
     * Nie zwracam wartości.
     */
    public void sendEmail(long assignmentId) {
        /* Future mail integration. */
    }
}
