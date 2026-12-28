package pl.uiwms.messaging;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;

@Service
public class ChatService {

    private final JdbcTemplate jdbc;
    private final CurrentAccess access;
    private final ChatFiles files;
    private final ChatBlobStore blobs;

    /**
     * Przygotowuję obiekt ChatService z przekazanych danych i zależności.
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param files pliki objęte operacją ({@code ChatFiles})
     * @param blobs serwis deduplikacji zawartości załączników ({@code ChatBlobStore})
     */
    public ChatService(
        JdbcTemplate jdbc,
        CurrentAccess access,
        ChatFiles files,
        ChatBlobStore blobs
    ) {
        this.jdbc = jdbc;
        this.access = access;
        this.files = files;
        this.blobs = blobs;
    }

    /**
     * Przygotowuję odpowiedź błędu niepoprawnych danych wejściowych.
     * @param text tekst do przetworzenia ({@code String})
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException bad(String text) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
    }

    /**
     * Przygotowuję błąd braku wskazanego zasobu.
     * @return wyjątek HTTP z kodem i komunikatem błędu do zgłoszenia przez wywołującego
     */
    private ResponseStatusException missing() {
        return new ResponseStatusException(
            HttpStatus.NOT_FOUND,
            "Rozmowa lub wiadomość jest niedostępna."
        );
    }

    /**
     * Sprawdzam uprawnienia administracyjne konta w komunikatorze.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return true dla roli konta ADMIN lub OWNER
     */
    private boolean admin(CurrentAccess.SessionUser u) {
        return u.role().equals("ADMIN") || u.role().equals("OWNER");
    }

    /**
     * Odczytuję aktualną sesję konta i wymagam aktywnego modułu komunikacji.
     * Zapytania obejmują tabele: iam.modules.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return profil aktywnej sesji z aktualnymi uprawnieniami
     */
    private CurrentAccess.SessionUser user(Authentication auth) {
        var u = access.user(auth);
        if (
            !Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT is_active FROM iam.modules WHERE code='chat'",
                    Boolean.class
                )
            )
        ) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Moduł komunikacji jest wyłączony."
            );
        }
        return u;
    }

    /**
     * Odczytuję liczbę dni retencji komunikatora, opcjonalnie utrzymując blokadę HOLDLOCK w transakcji.
     * Zapytania obejmują tabele: messaging.settings.
     * @param lock true włącza blokadę rekordu podczas odczytu w transakcji ({@code boolean})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    private int retention(boolean lock) {
        return jdbc.queryForObject(
            "SELECT retention_days FROM messaging.settings " +
                (lock ? "WITH(HOLDLOCK) " : "") +
                "WHERE id=1",
            Integer.class
        );
    }

    /**
     * Buduję predykat SQL zachowujący wiadomości w okresie retencji lub mające co najmniej jedną zakładkę.
     * Zapytania obejmują tabele: messaging.bookmarks.
     * @param alias alias tabeli w budowanym zapytaniu SQL ({@code String})
     * @return tekst ustalony przez metodę dla rozmów i wiadomości
     */
    private String retained(String alias) {
        return (
            "(" +
            alias +
            ".created_at>=DATEADD(day,?,SYSUTCDATETIME()) OR EXISTS(SELECT 1 FROM messaging.bookmarks saved WHERE saved.message_id=" +
            alias +
            ".id))"
        );
    }

    /**
     * Sprawdzam lub przygotowuję rozmowę grupową dla operacji.
     * Zapytania obejmują tabele: messaging.channels, messaging.channel_members.
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param lock true włącza blokadę rekordu podczas odczytu w transakcji ({@code boolean})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    private Map<String, Object> channel(long id, CurrentAccess.SessionUser u, boolean lock) {
        var rows = jdbc.queryForList(
            "SELECT c.*,cm.is_moderator,cm.joined_at,cm.joined_after_message_id FROM messaging.channels c " +
                (lock ? "WITH(UPDLOCK,HOLDLOCK) " : "") +
                "JOIN messaging.channel_members cm ON cm.channel_id=c.id AND cm.user_id=? WHERE c.id=? AND c.archived_at IS NULL",
            u.id(),
            id
        );
        if (
            rows.isEmpty() || ("ECHO".equals(rows.getFirst().get("conversation_kind")) && !admin(u))
        ) {
            throw missing();
        }
        return rows.getFirst();
    }

    /**
     * Sprawdzam wymagany zakres zarządzania przed wykonaniem operacji.
     * @param c przetwarzany wpis lub klient ({@code Map<String, Object>})
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @return true, jeśli wpis rozmowy wskazuje moderatora i rodzaj GROUP
     */
    private boolean manage(Map<String, Object> c, CurrentAccess.SessionUser u) {
        return (
            Boolean.TRUE.equals(c.get("is_moderator")) && "GROUP".equals(c.get("conversation_kind"))
        );
    }

    /**
     * Przygotowuję słowniki, uprawnienia i dane początkowe widoku.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    public Map<String, Object> context(Authentication auth) {
        var u = user(auth);
        return Map.of(
            "userId",
            u.id(),
            "maxWords",
            500,
            "maxCharacters",
            4000,
            "maxAttachments",
            5,
            "maxFileBytes",
            ChatFiles.MAX,
            "retentionDays",
            retention(false),
            "canUseEcho",
            admin(u)
        );
    }

    /**
     * Odczytuję odbiorców rozmów i wiadomości.
     * Zapytania obejmują tabele: iam.users.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param query zapytanie lub kryteria wyszukiwania ({@code String})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    public List<Map<String, Object>> contacts(Authentication auth, String query) {
        var u = user(auth);
        if (query.length() > 100) {
            throw bad("Wyszukiwanie może mieć najwyżej 100 znaków.");
        }
        String pattern =
            "%" +
            query
                .strip()
                .replace("~", "~~")
                .replace("%", "~%")
                .replace("_", "~_")
                .replace("[", "~[") +
            "%";
        var result = jdbc.queryForList(
            "SELECT TOP(40) id,display_name AS name,username,CAST(0 AS bit) AS echo FROM iam.users WHERE id<>? AND is_enabled=1 AND is_chat_echo=0 AND(display_name LIKE ? ESCAPE '~' OR username LIKE ? ESCAPE '~') ORDER BY display_name,id",
            u.id(),
            pattern,
            pattern
        );
        if (admin(u) && (query.isBlank() || "test echo".contains(query.toLowerCase(Locale.ROOT)))) {
            result.addAll(
                jdbc.queryForList(
                    "SELECT id,display_name AS name,username,CAST(1 AS bit) AS echo FROM iam.users WHERE is_chat_echo=1"
                )
            );
        }
        return result;
    }

    /**
     * Odnajduję lub tworzę rozmowę bezpośrednią między wskazanymi kontami.
     * Zapytania obejmują tabele: iam.users, messaging.channels.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param target miejsce docelowe lub wskazany zasób ({@code long})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    @Transactional
    public long direct(Authentication auth, long target) {
        var u = user(auth);
        if (target == u.id()) {
            throw bad("Wybierz innego rozmówcę.");
        }
        for (long id : new TreeSet<Long>(List.of(target, u.id()))) {
            jdbc.queryForList("SELECT id FROM iam.users WITH(UPDLOCK,HOLDLOCK) WHERE id=?", id);
        }
        var targets = jdbc.queryForList(
            "SELECT is_enabled,is_chat_echo FROM iam.users WHERE id=?",
            target
        );
        if (targets.isEmpty()) {
            throw missing();
        }
        boolean echo = Boolean.TRUE.equals(targets.getFirst().get("is_chat_echo"));
        if (echo && !admin(u)) {
            throw missing();
        }
        if (!echo && !Boolean.TRUE.equals(targets.getFirst().get("is_enabled"))) {
            throw bad("Konto rozmówcy jest nieaktywne.");
        }
        long low = Math.min(target, u.id()),
            high = Math.max(target, u.id());
        var existing = jdbc.queryForList(
            "SELECT id FROM messaging.channels WHERE pair_low=? AND pair_high=?",
            Long.class,
            low,
            high
        );
        if (!existing.isEmpty()) {
            return existing.getFirst();
        }
        long id = jdbc.queryForObject(
            "INSERT messaging.channels(name,channel_type,created_by,conversation_kind,pair_low,pair_high) OUTPUT INSERTED.id VALUES(N'Rozmowa prywatna','PRIVATE',?,?,?,?)",
            Long.class,
            u.id(),
            echo ? "ECHO" : "DIRECT",
            low,
            high
        );
        for (long member : List.of(u.id(), target)) {
            jdbc.update(
                "INSERT messaging.channel_members(channel_id,user_id) VALUES(?,?)",
                id,
                member
            );
        }
        return id;
    }

    /**
     * Odczytuję lub sprawdzam konta uczestników grupy.
     * Zapytania obejmują tabele: iam.users.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param ids identyfikatory wybranych elementów ({@code List<Long>})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    private TreeSet<Long> groupUsers(CurrentAccess.SessionUser u, List<Long> ids) {
        var members = new TreeSet<Long>(ids);
        members.add(u.id());
        if (members.size() < 2 || members.size() > 100) {
            throw bad("Grupa musi mieć od 2 do 100 osób, łącznie z Tobą.");
        }
        for (long id : members) {
            if (
                jdbc.queryForObject(
                    "SELECT COUNT(*) FROM iam.users WHERE id=? AND is_enabled=1 AND is_chat_echo=0",
                    Integer.class,
                    id
                ) != 1
            ) {
                throw bad("Do grupy można dodać tylko aktywne konta użytkowników.");
            }
        }
        return members;
    }

    /**
     * Przygotowuję grupę w zakresie rozmów i wiadomości.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param name nazwa elementu ({@code String})
     * @param ids identyfikatory wybranych elementów ({@code List<Long>})
     * @return liczba lub identyfikator ustalony przez metodę
     */
    @Transactional
    public long group(Authentication auth, String name, List<Long> ids) {
        var u = user(auth);
        var members = groupUsers(u, ids);
        long id = jdbc.queryForObject(
            "INSERT messaging.channels(name,channel_type,created_by,conversation_kind) OUTPUT INSERTED.id VALUES(?,'COMPANY',?,'GROUP')",
            Long.class,
            name.strip(),
            u.id()
        );
        for (long member : members) {
            jdbc.update(
                "INSERT messaging.channel_members(channel_id,user_id,is_moderator) VALUES(?,?,?)",
                id,
                member,
                member == u.id()
            );
        }
        audit(u.id(), "chat.group.create", id, "{}");
        return id;
    }

    /**
     * Aktualizuję dane i skład grupy zgodnie z uprawnieniami jej uczestnika.
     * Zapytania obejmują tabele: messaging.channel_members, messaging.messages, messaging.channels.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param name nazwa elementu ({@code String})
     * @param ids identyfikatory wybranych elementów ({@code List<Long>})
     * @param expectedVersion wersja rekordu otrzymana przy odczycie, służąca do wykrywania konfliktów ({@code String})
     * Nie zwracam wartości.
     */
    @Transactional
    public void editGroup(
        Authentication auth,
        long id,
        String name,
        List<Long> ids,
        String expectedVersion
    ) {
        var u = user(auth);
        var c = channel(id, u, true);
        if (!manage(c, u)) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Tylko twórca grupy może zmieniać jej skład."
            );
        }
        if (!groupVersion(c, id).equalsIgnoreCase(expectedVersion)) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Skład grupy został zmieniony. Otwórz go ponownie."
            );
        }
        var members = groupUsers(u, ids);
        var before = jdbc.queryForList(
            "SELECT user_id FROM messaging.channel_members WHERE channel_id=?",
            Long.class,
            id
        );
        for (long old : before) {
            if (!members.contains(old)) {
                jdbc.update(
                    "DELETE messaging.channel_members WHERE channel_id=? AND user_id=?",
                    id,
                    old
                );
            }
        }
        for (long member : members) {
            if (!before.contains(member)) {
                jdbc.update(
                    "INSERT messaging.channel_members(channel_id,user_id,joined_after_message_id) SELECT ?,?,COALESCE(MAX(id),0) FROM messaging.messages WHERE channel_id=?",
                    id,
                    member,
                    id
                );
            }
        }
        jdbc.update("UPDATE messaging.channels SET name=? WHERE id=?", name.strip(), id);
        audit(u.id(), "chat.group.members", id, "{\"memberCount\":" + members.size() + "}");
    }

    /**
     * Usuwam członkostwo w grupie i wynikający z niego dostęp do rozmowy.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * Nie zwracam wartości.
     */
    @Transactional
    public void leave(Authentication auth, long id) {
        var u = user(auth);
        var c = channel(id, u, true);
        if (!"GROUP".equals(c.get("conversation_kind"))) {
            throw bad("Możesz opuścić tylko rozmowę grupową.");
        }
        if (manage(c, u)) {
            throw bad("Twórca grupy pozostaje jej moderatorem i nie może jej opuścić.");
        }
        jdbc.update(
            "DELETE messaging.channel_members WHERE channel_id=? AND user_id=?",
            id,
            u.id()
        );
        audit(u.id(), "chat.group.leave", id, "{}");
    }

    /**
     * Sprawdzam wersję grupy przed zmianą jej danych.
     * Zapytania obejmują tabele: messaging.channel_members.
     * @param c przetwarzany wpis lub klient ({@code Map<String, Object>})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @return tekst ustalony przez metodę dla rozmów i wiadomości
     */
    private String groupVersion(Map<String, Object> c, long id) {
        return hash(
            c.get("name") +
                "|" +
                jdbc
                    .queryForList(
                        "SELECT user_id,is_moderator,joined_after_message_id FROM messaging.channel_members WHERE channel_id=? ORDER BY user_id",
                        id
                    )
                    .toString()
        );
    }

    /**
     * Odczytuję szczegóły rozmów i wiadomości.
     * Zapytania obejmują tabele: messaging.channel_members, iam.users.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    public Map<String, Object> detail(Authentication auth, long id) {
        var u = user(auth);
        var c = channel(id, u, false);
        var members = jdbc.queryForList(
            "SELECT u.id,u.display_name AS name,u.is_enabled AS enabled,u.is_chat_echo AS echo,cm.is_moderator AS moderator FROM messaging.channel_members cm JOIN iam.users u ON u.id=cm.user_id WHERE cm.channel_id=? ORDER BY u.display_name,u.id",
            id
        );
        String name = (String) c.get("name");
        if (!"GROUP".equals(c.get("conversation_kind"))) {
            name = (String) members
                .stream()
                .filter(m -> ((Number) m.get("id")).longValue() != u.id())
                .findFirst()
                .orElseThrow()
                .get("name");
        }
        return Map.of(
            "id",
            id,
            "name",
            name,
            "kind",
            c.get("conversation_kind"),
            "version",
            groupVersion(c, id),
            "canManage",
            manage(c, u),
            "members",
            members
        );
    }

    /**
     * Odczytuję rozmowy, w których uczestniczy bieżące konto.
     * Zapytania obejmują tabele: messaging.channel_members, iam.users, messaging.messages, messaging.channels.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    public List<Map<String, Object>> conversations(Authentication auth) {
        var u = user(auth);
        int days = retention(false);
        return jdbc.queryForList(
            """
            SELECT c.id,CASE WHEN c.conversation_kind='GROUP' THEN c.name ELSE
             (SELECT TOP(1) other.display_name FROM messaging.channel_members x JOIN iam.users other ON other.id=x.user_id WHERE x.channel_id=c.id AND x.user_id<>?) END AS name,
            c.conversation_kind AS kind,c.last_activity_at AS lastActivity,
            COALESCE((SELECT COUNT(*) FROM messaging.messages m WHERE m.channel_id=c.id AND m.id>cm.last_read_message_id AND m.sender_id<>? AND m.id>cm.joined_after_message_id AND m.deleted_at IS NULL AND %s),0) AS unread,
            (SELECT TOP(1) CASE WHEN LEN(m.body)>0 THEN LEFT(m.body,100) ELSE N'Załącznik' END FROM messaging.messages m WHERE m.channel_id=c.id AND m.id>cm.joined_after_message_id AND m.deleted_at IS NULL AND %s ORDER BY m.id DESC) AS preview
            FROM messaging.channels c JOIN messaging.channel_members cm ON cm.channel_id=c.id AND cm.user_id=?
            WHERE c.archived_at IS NULL AND(c.conversation_kind<>'ECHO' OR ?=1)
            AND(c.conversation_kind='GROUP' OR c.created_by=? OR EXISTS(SELECT 1 FROM messaging.messages x WHERE x.channel_id=c.id))
            AND(c.last_activity_at>=DATEADD(day,?,SYSUTCDATETIME()) OR EXISTS(SELECT 1 FROM messaging.messages m WHERE m.channel_id=c.id AND m.id>cm.joined_after_message_id AND m.deleted_at IS NULL AND %s))
            ORDER BY c.last_activity_at DESC,c.id DESC
            """.formatted(retained("m"), retained("m"), retained("m")),
            u.id(),
            u.id(),
            -days,
            -days,
            u.id(),
            admin(u),
            u.id(),
            -days,
            -days
        );
    }

    /**
     * Składam DTO wiadomości z wiersza SQL, dodając zakładkę użytkownika, ochronę retencji, załączniki oraz termin w UTC.
     * Zapytania obejmują tabele: messaging.bookmarks, messaging.attachments, messaging.file_blobs.
     * @param row wiersz lub jego indeks ({@code Map<String, Object>})
     * @param user bieżący użytkownik lub login ({@code long})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    private Map<String, Object> message(Map<String, Object> row, long user) {
        long id = ((Number) row.get("id")).longValue();
        var dto = new LinkedHashMap<String, Object>();
        dto.put("id", id);
        dto.put("channelId", row.get("channel_id"));
        dto.put("senderId", row.get("sender_id"));
        dto.put("sender", row.get("sender"));
        dto.put("body", row.get("body"));
        dto.put("toolReminderJson", row.get("tool_reminder_json"));
        dto.put(
            "createdAt",
            ((java.sql.Timestamp) row.get("created_at"))
                .toLocalDateTime()
                .toInstant(java.time.ZoneOffset.UTC)
        );
        dto.put(
            "saved",
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM messaging.bookmarks WHERE message_id=? AND user_id=?",
                Integer.class,
                id,
                user
            ) > 0
        );
        dto.put(
            "preserved",
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM messaging.bookmarks WHERE message_id=?",
                Integer.class,
                id
            ) > 0
        );
        dto.put(
            "attachments",
            jdbc.queryForList(
                "SELECT a.id,a.filename,b.byte_size AS size,b.sha256 FROM messaging.attachments a JOIN messaging.file_blobs b ON b.id=a.blob_id WHERE a.message_id=? ORDER BY a.filename,a.id",
                id
            )
        );
        return dto;
    }

    /**
     * Przygotowuję część zapytania odczytującą wiadomości i ich metadane.
     * Zapytania obejmują tabele: messaging.messages, iam.users.
     * @return tekst ustalony przez metodę dla rozmów i wiadomości
     */
    private String messageSelect() {
        return "SELECT m.*,u.display_name AS sender FROM messaging.messages m JOIN iam.users u ON u.id=m.sender_id ";
    }

    /**
     * Sprawdzam dostęp do wskazanej wiadomości w granicach historii uczestnika.
     * Zapytania obejmują tabele: messaging.messages.
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param lock true włącza blokadę rekordu podczas odczytu w transakcji ({@code boolean})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    private Map<String, Object> visibleMessage(long id, CurrentAccess.SessionUser u, boolean lock) {
        int days = retention(lock);
        var initial = jdbc.queryForList(
            "SELECT channel_id FROM messaging.messages WHERE id=?",
            Long.class,
            id
        );
        if (initial.isEmpty()) {
            throw missing();
        }
        var c = channel(initial.getFirst(), u, lock);
        var rows = jdbc.queryForList(
            messageSelect() +
                "WHERE m.id=? AND m.deleted_at IS NULL AND m.id>? AND " +
                retained("m"),
            id,
            c.get("joined_after_message_id"),
            -days
        );
        if (rows.isEmpty()) {
            throw missing();
        }
        return rows.getFirst();
    }

    /**
     * Odczytuję stronę wiadomości dostępną bieżącemu uczestnikowi rozmowy.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param channelId identyfikator channel ({@code long})
     * @param before stan przed zmianą ({@code Long})
     * @param after stan po zmianie ({@code Long})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    public Map<String, Object> messages(
        Authentication auth,
        long channelId,
        Long before,
        Long after
    ) {
        var u = user(auth);
        var c = channel(channelId, u, false);
        if (before != null && after != null) {
            throw bad("Wybierz jeden kierunek stronicowania.");
        }
        int days = retention(false);
        var args = new ArrayList<Object>(
            List.of(channelId, c.get("joined_after_message_id"), -days)
        );
        String condition = "";
        if (before != null) {
            condition = " AND m.id<?";
            args.add(before);
        }
        if (after != null) {
            condition = " AND m.id>?";
            args.add(after);
        }
        var rows = jdbc.queryForList(
            messageSelect().replace("SELECT m.*", "SELECT TOP(51) m.*") +
                "WHERE m.channel_id=? AND m.id>? AND m.deleted_at IS NULL AND " +
                retained("m") +
                condition +
                " ORDER BY m.id " +
                (after == null ? "DESC" : "ASC"),
            args.toArray()
        );
        boolean more = rows.size() > 50;
        if (more) {
            rows.removeLast();
        }
        if (after == null) {
            Collections.reverse(rows);
        }
        return Map.of(
            "items",
            rows
                .stream()
                .map(r -> message(r, u.id()))
                .toList(),
            "hasMore",
            more
        );
    }

    /**
     * Odczytuję zapisane wiadomości dostępne dla bieżącego uczestnika.
     * Zapytania obejmują tabele: messaging.bookmarks, messaging.channel_members, messaging.channels.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param before stan przed zmianą ({@code Long})
     * @return kolekcja wyników dotyczących rozmów i wiadomości
     */
    public List<Map<String, Object>> bookmarks(Authentication auth, Long before) {
        var u = user(auth);
        int days = retention(false);
        return jdbc
            .queryForList(
                messageSelect() +
                    "JOIN messaging.bookmarks own ON own.message_id=m.id AND own.user_id=? JOIN messaging.channel_members cm ON cm.channel_id=m.channel_id AND cm.user_id=? JOIN messaging.channels c ON c.id=m.channel_id WHERE m.id>cm.joined_after_message_id AND m.deleted_at IS NULL AND c.archived_at IS NULL AND(c.conversation_kind<>'ECHO' OR ?=1) AND m.id<? AND " +
                    retained("m") +
                    " ORDER BY m.id DESC OFFSET 0 ROWS FETCH NEXT 50 ROWS ONLY",
                u.id(),
                u.id(),
                admin(u),
                before == null ? Long.MAX_VALUE : before,
                -days
            )
            .stream()
            .map(r -> message(r, u.id()))
            .toList();
    }

    /**
     * Zapisuję lub usuwam osobistą zakładkę chroniącą wiadomość przed retencją.
     * Zapytania obejmują tabele: messaging.bookmarks.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param saved stan osobistej zakładki wiadomości ({@code boolean})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @Transactional
    public Map<String, Object> bookmark(Authentication auth, long id, boolean saved) {
        var u = user(auth);
        visibleMessage(id, u, true);
        if (saved) {
            jdbc.update(
                "IF NOT EXISTS(SELECT 1 FROM messaging.bookmarks WHERE message_id=? AND user_id=?) INSERT messaging.bookmarks(message_id,user_id) VALUES(?,?)",
                id,
                u.id(),
                id,
                u.id()
            );
        } else {
            jdbc.update("DELETE messaging.bookmarks WHERE message_id=? AND user_id=?", id, u.id());
        }
        return Map.of(
            "saved",
            saved,
            "preserved",
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM messaging.bookmarks WHERE message_id=?",
                Integer.class,
                id
            ) > 0
        );
    }

    /**
     * Przesuwam znacznik odczytu uczestnika do istniejącej wiadomości nie późniejszej niż through, bez cofania wcześniejszego odczytu.
     * Zapytania obejmują tabele: messaging.messages, messaging.channel_members.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param through identyfikator granicznej wiadomości ({@code long})
     * Nie zwracam wartości.
     */
    @Transactional
    public void read(Authentication auth, long id, long through) {
        var u = user(auth);
        var c = channel(id, u, true);
        Long max = jdbc.queryForObject(
            "SELECT COALESCE(MAX(id),0) FROM messaging.messages WHERE channel_id=? AND id<=? AND id>?",
            Long.class,
            id,
            through,
            c.get("joined_after_message_id")
        );
        jdbc.update(
            "UPDATE messaging.channel_members SET last_read_message_id=CASE WHEN last_read_message_id<? THEN ? ELSE last_read_message_id END WHERE channel_id=? AND user_id=?",
            max,
            max,
            id,
            u.id()
        );
    }

    /**
     * Obliczam sumę kontrolną lub skrót używany przez operację.
     * @param text tekst do przetworzenia ({@code String})
     * @return suma kontrolna lub skrót używany przez operację
     */
    private String hash(String text) {
        try {
            return HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))
            );
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    /**
     * Wysyłam dane rozmów i wiadomości.
     * Zapytania obejmują tabele: messaging.channel_members, iam.users, messaging.channels.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param body treść żądania ({@code String})
     * @param nonce identyfikator ponowienia wysłania wiadomości ({@code UUID})
     * @param uploads wybrane załączniki ({@code List<MultipartFile>})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    @Transactional
    public Map<String, Object> send(
        Authentication auth,
        long id,
        String body,
        UUID nonce,
        List<MultipartFile> uploads
    ) {
        var u = user(auth);
        retention(true);
        var c = channel(id, u, true);
        if (body == null) {
            body = "";
        }
        if (
            body.length() > 4000 ||
            Pattern.compile("(?U)\\S+").matcher(body).results().count() > 500
        ) {
            throw bad("Wiadomość może mieć najwyżej 500 słów i 4000 znaków.");
        }
        if (uploads == null) {
            uploads = List.of();
        }
        if (uploads.size() > 5) {
            throw bad("Jedna wiadomość może zawierać najwyżej 5 plików.");
        }
        if (body.isBlank() && uploads.isEmpty()) {
            throw bad("Napisz wiadomość lub dodaj plik.");
        }
        if (
            "DIRECT".equals(c.get("conversation_kind")) &&
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM messaging.channel_members cm JOIN iam.users u ON u.id=cm.user_id WHERE cm.channel_id=? AND u.is_enabled=0",
                Integer.class,
                id
            ) > 0
        ) {
            throw bad("Konto rozmówcy jest nieaktywne.");
        }
        var stored = new ArrayList<ChatFiles.Stored>();
        for (var upload : uploads) {
            stored.add(blobs.stage(upload));
        }
        StringBuilder signature = new StringBuilder(body.length() + 100);
        signature.append(body.length()).append(':').append(body);
        for (var file : stored) {
            signature
                .append('|')
                .append(file.filename().length())
                .append(':')
                .append(file.filename())
                .append(':')
                .append(file.size())
                .append(':')
                .append(file.sha256());
        }
        String requestHash = hash(signature.toString());
        var repeated = jdbc.queryForList(
            messageSelect() + "WHERE m.sender_id=? AND m.client_nonce=?",
            u.id(),
            nonce.toString()
        );
        if (!repeated.isEmpty()) {
            var old = repeated.getFirst();
            if (
                ((Number) old.get("channel_id")).longValue() != id ||
                !requestHash.equals(old.get("request_hash"))
            ) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Identyfikator wysyłania został już użyty dla innej wiadomości."
                );
            }
            for (var file : stored) {
                files.delete(file.id());
            }
            return message(old, u.id());
        }
        var resolved = blobs.resolve(stored);
        long mid = jdbc.queryForObject(
            "INSERT messaging.messages(channel_id,sender_id,body,client_nonce,request_hash) OUTPUT INSERTED.id VALUES(?,?,?,?,?)",
            Long.class,
            id,
            u.id(),
            body,
            nonce.toString(),
            requestHash
        );
        for (var file : resolved) {
            attach(mid, file);
        }
        if ("ECHO".equals(c.get("conversation_kind"))) {
            long bot = jdbc.queryForObject(
                "SELECT id FROM iam.users WHERE is_chat_echo=1",
                Long.class
            );
            long echo = jdbc.queryForObject(
                "INSERT messaging.messages(channel_id,sender_id,body) OUTPUT INSERTED.id VALUES(?,?,?)",
                Long.class,
                id,
                bot,
                body
            );
            for (var file : resolved) {
                attach(echo, file);
            }
        }
        jdbc.update(
            "UPDATE messaging.channels SET last_activity_at=SYSUTCDATETIME() WHERE id=?",
            id
        );
        return message(jdbc.queryForList(messageSelect() + "WHERE m.id=?", mid).getFirst(), u.id());
    }

    /**
     * Przypisuję plik do wiadomości z zachowaniem kontroli zawartości i dostępu.
     * @param mid identyfikator wiadomości ({@code long})
     * @param file przesyłany lub odczytywany plik ({@code ChatFiles.Stored})
     * Nie zwracam wartości.
     */
    private void attach(long mid, ChatFiles.Stored file) {
        jdbc.update(
            "INSERT messaging.attachments(id,message_id,blob_id,filename) VALUES(?,?,?,?)",
            UUID.randomUUID().toString(),
            mid,
            file.id().toString(),
            file.filename()
        );
    }

    /**
     * Odczytuję przypisanie załącznika dostępne dla uczestnika rozmowy.
     * Zapytania obejmują tabele: messaging.attachments, messaging.file_blobs.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code UUID})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    public Map<String, Object> attachment(Authentication auth, UUID id) {
        var u = user(auth);
        var rows = jdbc.queryForList(
            "SELECT a.*,b.byte_size,b.sha256 FROM messaging.attachments a JOIN messaging.file_blobs b ON b.id=a.blob_id WHERE a.id=?",
            id.toString()
        );
        if (rows.isEmpty()) {
            throw missing();
        }
        visibleMessage(((Number) rows.getFirst().get("message_id")).longValue(), u, false);
        return rows.getFirst();
    }

    /**
     * Odczytuję lub zapisuję ustawienia rozmów i wiadomości.
     * Zapytania obejmują tabele: messaging.settings.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji rozmów i wiadomości przeznaczone do odpowiedzi API
     */
    public Map<String, Object> settings(Authentication auth) {
        var u = user(auth);
        requireSettings(u);
        var row = jdbc.queryForList("SELECT * FROM messaging.settings WHERE id=1").getFirst();
        return Map.of(
            "retentionDays",
            row.get("retention_days"),
            "version",
            HexFormat.of().formatHex((byte[]) row.get("version"))
        );
    }

    /**
     * Wymagam możliwości zarządzania dostępem oraz globalnego uprawnienia system.manage do konfiguracji komunikatora.
     * @param u profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * Nie zwracam wartości.
     */
    private void requireSettings(CurrentAccess.SessionUser u) {
        if (
            !u.canManageAccess() ||
            !Boolean.TRUE.equals(
                jdbc.queryForObject(
                    "SELECT iam.has_permission(?,'system.manage',NULL)",
                    Boolean.class,
                    u.id()
                )
            )
        ) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Wymagany pełny dostęp administratora do konfiguracji."
            );
        }
    }

    /**
     * Odczytuję lub zapisuję ustawienia rozmów i wiadomości.
     * Zapytania obejmują tabele: messaging.settings.
     * Zmiany wykonuję w transakcji.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param days liczba dni ({@code int})
     * @param version wersja rekordu lub formatu ({@code String})
     * @param acknowledge potwierdzenie wcześniejszego trwałego usuwania niezapisanych wiadomości i plików przy skróceniu retencji ({@code boolean})
     * Nie zwracam wartości.
     */
    @Transactional
    public void settings(Authentication auth, int days, String version, boolean acknowledge) {
        var u = user(auth);
        requireSettings(u);
        int old = retention(true);
        if (days < old && !acknowledge) {
            throw bad(
                "Skrócenie retencji wymaga potwierdzenia wcześniejszego trwałego usuwania niezapisanych wiadomości i plików."
            );
        }
        if (
            jdbc.update(
                "UPDATE messaging.settings SET retention_days=? WHERE id=1 AND version=?",
                days,
                HexFormat.of().parseHex(version)
            ) != 1
        ) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Ustawienia zostały zmienione. Otwórz je ponownie."
            );
        }
        audit(
            u.id(),
            "chat.retention.change",
            1,
            "{\"before\":" + old + ",\"after\":" + days + "}"
        );
    }

    /**
     * Zapisuję autora i szczegóły zmiany w historii operacji.
     * @param user bieżący użytkownik lub login ({@code long})
     * @param action rodzaj akcji do wykonania ({@code String})
     * @param id identyfikator zasobu objętego operacją rozmów i wiadomości ({@code long})
     * @param json dane JSON ({@code String})
     * Nie zwracam wartości.
     */
    private void audit(long user, String action, long id, String json) {
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,?,'chat',?,?)",
            user,
            action,
            Long.toString(id),
            json
        );
    }

    /**
     * Sprzątam zasoby należące do wykonywanej operacji lub testu.
     * Zapytania obejmują tabele: messaging.messages, messaging.bookmarks, messaging.channels.
     * Zmiany wykonuję w transakcji.
     * @return liczba lub identyfikator ustalony przez metodę
     */
    @Transactional
    public int cleanup() {
        int days = retention(true),
            deleted = 0;
        var channels = jdbc.queryForList(
            "SELECT DISTINCT TOP(100) channel_id FROM messaging.messages WHERE created_at<DATEADD(day,?,SYSUTCDATETIME()) AND NOT EXISTS(SELECT 1 FROM messaging.bookmarks b WHERE b.message_id=messaging.messages.id) ORDER BY channel_id",
            Long.class,
            -days
        );
        for (long id : channels) {
            jdbc.queryForList(
                "SELECT id FROM messaging.channels WITH(UPDLOCK,HOLDLOCK) WHERE id=?",
                id
            );
            deleted += jdbc.update(
                "DELETE TOP(500) m FROM messaging.messages m WHERE m.channel_id=? AND m.created_at<DATEADD(day,?,SYSUTCDATETIME()) AND NOT EXISTS(SELECT 1 FROM messaging.bookmarks b WHERE b.message_id=m.id)",
                id,
                -days
            );
        }
        return deleted;
    }

    /**
     * Zbieram identyfikatory plików wymagające sprawdzenia podczas sprzątania.
     * Nie zwracam wartości.
     */
    public void collectFiles() {
        blobs.collect();
    }
}
