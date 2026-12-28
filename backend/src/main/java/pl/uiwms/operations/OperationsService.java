package pl.uiwms.operations;

import java.io.IOException;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.identity.CurrentAccess;
import tools.jackson.databind.ObjectMapper;

@Service
public class OperationsService {

    private final Path directory;
    private final ObjectMapper json = new ObjectMapper();
    private final CurrentAccess access;
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;

    /**
     * Przygotowuję obiekt OperationsService z przekazanych danych i zależności.
     * @param directory katalog operacji ({@code String})
     * @param access serwis ustalający tożsamość i aktualne uprawnienia ({@code CurrentAccess})
     * @param jdbc klient SQL używany do odczytu i zapisu danych ({@code JdbcTemplate})
     * @param passwords mechanizm weryfikacji haseł ({@code PasswordEncoder})
     */
    public OperationsService(
        @Value("${app.operations.control-dir:.local/backup-control}") String directory,
        CurrentAccess access,
        JdbcTemplate jdbc,
        PasswordEncoder passwords
    ) {
        this.directory = Path.of(directory);
        this.access = access;
        this.jdbc = jdbc;
        this.passwords = passwords;
    }

    /**
     * Odczytuję mapę JSON z katalogu sterującego agenta; brak pliku zastępuję fallback, a błędny plik zgłaszam jako HTTP 503.
     * @param name nazwa elementu ({@code String})
     * @param fallback wartość używana przy braku pliku stanu ({@code Map<String, Object>})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    public Map<String, Object> read(String name, Map<String, Object> fallback) {
        try {
            var path = directory.resolve(name);
            if (!Files.exists(path)) {
                return fallback;
            }
            Map<String, Object> value = json.readValue(Files.readString(path), Map.class);
            if (value == null) {
                throw new IOException();
            }
            return value;
        } catch (Exception e) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Nie mogę odczytać stanu operacji technicznych."
            );
        }
    }

    /**
     * Odczytuję lub ustawiam stan przerwy technicznej.
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    public Map<String, Object> maintenance() {
        var value = read(
            "maintenance.json",
            Map.of("active", false, "adminAllowed", false, "epoch", "")
        );
        if (
            !(value.get("active") instanceof Boolean) ||
            !(value.get("adminAllowed") instanceof Boolean) ||
            !(value.get("epoch") instanceof String)
        ) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Stan przerwy technicznej wymaga sprawdzenia."
            );
        }
        return value;
    }

    /**
     * Udostępniam publiczny stan przerwy technicznej bez poufnej konfiguracji.
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    public Map<String, Object> publicStatus() {
        var state = maintenance();
        return Map.of(
            "active",
            Boolean.TRUE.equals(state.get("active")),
            "adminAllowed",
            Boolean.TRUE.equals(state.get("adminAllowed")),
            "endsAt",
            state.getOrDefault("endsAt", ""),
            "message",
            state.getOrDefault("message", ""),
            "epoch",
            state.getOrDefault("epoch", "")
        );
    }

    /**
     * Sprawdzam możliwość operacji na danych kopii i przerwy technicznej.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param permission kod sprawdzanego uprawnienia ({@code String})
     * @return true dla właściciela albo administratora z podanym globalnym uprawnieniem
     */
    public boolean allowed(CurrentAccess.SessionUser user, String permission) {
        return (
            user.role().equals("OWNER") ||
            (user.role().equals("ADMIN") &&
                Boolean.TRUE.equals(
                    jdbc.queryForObject(
                        "SELECT iam.has_permission(?,?,NULL)",
                        Boolean.class,
                        user.id(),
                        permission
                    )
                ))
        );
    }

    /**
     * Wymagam dostępu do kopii i przerwy technicznej.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param permission kod sprawdzanego uprawnienia ({@code String})
     * @return profil sesji ze sprawdzonym zakresem dostępu
     */
    public CurrentAccess.SessionUser require(Authentication auth, String permission) {
        var user = access.user(auth);
        if (!allowed(user, permission)) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Brak uprawnienia do tej operacji technicznej."
            );
        }
        return user;
    }

    /**
     * Ponownie sprawdzam hasło bieżącego konta przed operacją administracyjną.
     * Zapytania obejmują tabele: iam.credentials.
     * @param user profil bieżącego konta z aktualnymi uprawnieniami ({@code CurrentAccess.SessionUser})
     * @param password hasło używane przez tę operację; nie umieszczam go w komentarzach ani logach ({@code String})
     * Nie zwracam wartości.
     */
    public void reauthenticate(CurrentAccess.SessionUser user, String password) {
        String hash = jdbc.queryForObject(
            "SELECT password_hash FROM iam.credentials WHERE user_id=?",
            String.class,
            user.id()
        );
        if (password == null || password.length() > 200 || !passwords.matches(password, hash)) {
            throw new ResponseStatusException(
                HttpStatus.FORBIDDEN,
                "Potwierdź operację swoim aktualnym hasłem."
            );
        }
    }

    /**
     * Odczytuję dane i dostępne akcje panelu administracyjnego.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    public Map<String, Object> panel(Authentication auth) {
        var user = require(auth, "backups.read");
        var heartbeat = read("agent.json", Map.of());
        boolean online = false;
        try {
            online = Instant.parse(heartbeat.get("heartbeatAt").toString()).isAfter(
                Instant.now().minusSeconds(40)
            );
        } catch (Exception ignored) {}
        return Map.of(
            "online",
            online,
            "maintenance",
            publicStatus(),
            "settings",
            read("settings.json", Map.of()),
            "catalog",
            read("catalog.json", Map.of("items", List.of())),
            "job",
            read("job.json", Map.of()),
            "history",
            read("history.json", Map.of("items", List.of())),
            "permissions",
            Map.of(
                "create",
                allowed(user, "backups.create"),
                "restore",
                allowed(user, "backups.restore"),
                "configure",
                allowed(user, "backups.configure")
            )
        );
    }

    /**
     * Zapisuję JSON do pliku tymczasowego i atomowo zastępuję wskazany plik sterujący; nieudany zapis zgłaszam jako HTTP 503.
     * @param name nazwa elementu ({@code String})
     * @param value wartość wejściowa do sprawdzenia lub przekształcenia ({@code Object})
     * Nie zwracam wartości.
     */
    public synchronized void write(String name, Object value) {
        try {
            Files.createDirectories(directory);
            Path temp = Files.createTempFile(directory, "write-", ".tmp");
            try {
                Files.writeString(temp, json.writeValueAsString(value));
                Files.move(
                    temp,
                    directory.resolve(name),
                    StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING
                );
            } finally {
                Files.deleteIfExists(temp);
            }
        } catch (IOException e) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Nie mogę zapisać zlecenia dla agenta."
            );
        }
    }

    /**
     * Sprawdzam prawo, hasło, potwierdzenie, dostępność agenta i brak innej operacji, zapisuję audyt i dodaję zlecenie do pending.json.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param type typ elementu ({@code String})
     * @param archiveId identyfikator archive ({@code String})
     * @param password hasło używane przez tę operację; nie umieszczam go w komentarzach ani logach ({@code String})
     * @param confirmation identyfikator kopii wpisany w potwierdzeniu operacji ({@code String})
     * @return mapa z identyfikatorem zlecenia i statusem queued; samo zlecenie wykona agent
     */
    public synchronized Object enqueue(
        Authentication auth,
        String type,
        String archiveId,
        String password,
        String confirmation
    ) {
        var user = require(auth, type.equals("restore") ? "backups.restore" : "backups.create");
        reauthenticate(user, password);
        if (!Boolean.TRUE.equals(panel(auth).get("online"))) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "Agent kopii jest niedostępny."
            );
        }
        if (!Set.of("create", "validate", "restore").contains(type)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (!type.equals("create") && (archiveId == null || !archiveId.matches("[a-f0-9]{32}"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Wybierz kopię z listy.");
        }
        if (!type.equals("create")) {
            Object items = read("catalog.json", Map.of("items", List.of())).get("items");
            boolean found =
                items instanceof List<?> list &&
                list
                    .stream()
                    .anyMatch(
                        value ->
                            value instanceof Map<?, ?> row &&
                            archiveId.equals(row.get("id")) &&
                            !"failed".equals(row.get("validation"))
                    );
            if (!found) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Kopia jest niedostępna albo nie przeszła kontroli integralności."
                );
            }
        }
        String phrase = type.equals("restore") ? "ODTWORZ " + archiveId : "POTWIERDZ";
        if (!phrase.equals(confirmation)) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Nieprawidłowy tekst potwierdzenia."
            );
        }
        String id = UUID.randomUUID().toString();
        var job = read("job.json", Map.of());
        if (
            Set.of("queued", "running").contains(job.getOrDefault("status", "")) ||
            Files.exists(directory.resolve("pending.json")) ||
            Files.exists(directory.resolve("running.json"))
        ) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Inna operacja jest w toku.");
        }
        var request = Map.of(
            "id",
            id,
            "type",
            type,
            "archiveId",
            archiveId == null ? "" : archiveId,
            "actor",
            Map.of("id", user.id(), "name", user.displayName(), "username", user.username()),
            "requestedAt",
            Instant.now().toString()
        );
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,?,'backup_operation',?,?)",
            user.id(),
            "backup." + type + ".requested",
            id,
            "{\"archiveId\":\"" + (archiveId == null ? "" : archiveId) + "\"}"
        );
        try {
            Files.createDirectories(directory);
            Path lock = directory.resolve("queue.lock");
            Files.createDirectory(lock);
            try {
                if (
                    Files.exists(directory.resolve("pending.json")) ||
                    Files.exists(directory.resolve("running.json"))
                ) {
                    throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Inna operacja jest w toku."
                    );
                }
                write("pending.json", request);
            } finally {
                Files.deleteIfExists(lock);
            }
        } catch (IOException e) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Nie udało się dodać zlecenia. Odśwież panel."
            );
        }
        return Map.of("id", id, "status", "queued");
    }

    /**
     * Odczytuję lub zapisuję ustawienia kopii i przerwy technicznej.
     * @param auth bieżące uwierzytelnienie wykonawcy ({@code Authentication})
     * @param input dane wejściowe żądania ({@code Map<String, Object>})
     * @param password hasło używane przez tę operację; nie umieszczam go w komentarzach ani logach ({@code String})
     * @param version wersja rekordu lub formatu ({@code long})
     * @param defer flaga jednorazowego odroczenia kopii ({@code boolean})
     * @return dane operacji kopii i przerwy technicznej przeznaczone do odpowiedzi API
     */
    public synchronized Object settings(
        Authentication auth,
        Map<String, Object> input,
        String password,
        long version,
        boolean defer
    ) {
        var user = require(auth, "backups.configure");
        reauthenticate(user, password);
        var current = new HashMap<>(read("settings.json", Map.of()));
        if (((Number) current.getOrDefault("version", 0)).longValue() != version) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Ustawienia zmieniły się. Odśwież panel."
            );
        }
        if (
            Files.exists(directory.resolve("running.json")) ||
            Files.exists(directory.resolve("pending.json"))
        ) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Operacja jest w toku.");
        }
        if (defer) {
            if (Boolean.TRUE.equals(maintenance().get("active"))) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Przerwa już się rozpoczęła."
                );
            }
            var zone = ZoneId.of("Europe/Warsaw");
            var now = ZonedDateTime.now(zone);
            var next = now
                .toLocalDate()
                .atTime(LocalTime.parse(current.getOrDefault("time", "00:00").toString()))
                .atZone(zone);
            if (!next.isAfter(now)) {
                next = next.plusDays(1);
            }
            if (next.toInstant().toString().equals(current.get("deferredSlot"))) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Ten termin został już odroczony o 24 godziny."
                );
            }
            current.put("deferredSlot", next.toInstant().toString());
        } else {
            String time = Objects.toString(input.get("time"), "");
            if (!time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Wybierz poprawną godzinę."
                );
            }
            int minutes = ((Number) input.getOrDefault("windowMinutes", 60)).intValue(),
                keep = ((Number) input.getOrDefault("keepCount", 14)).intValue();
            if (minutes < 60 || minutes > 240 || keep < 2 || keep > 365) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Przerwa: 60-240 minut. Retencja: 2-365 kopii."
                );
            }
            current.put("enabled", Boolean.TRUE.equals(input.get("enabled")));
            current.put("time", time);
            current.put("windowMinutes", minutes);
            current.put("keepCount", keep);
        }
        current.put("version", version + 1);
        current.put("changedBy", user.displayName());
        current.put("changedAt", Instant.now().toString());
        current.put("zone", "Europe/Warsaw");
        jdbc.update(
            "INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES(?,?,'backup_schedule','system')",
            user.id(),
            defer ? "backup.schedule.deferred" : "backup.schedule.updated"
        );
        write("settings.json", current);
        return current;
    }
}
