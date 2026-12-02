package pl.uiwms.calendar;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import pl.uiwms.organization.OrganizationAccess;

@RestController
@RequestMapping("/api/v1/calendar")
public class CalendarController {
    private static final ZoneId ZONE=ZoneId.of("Europe/Warsaw");
    private final JdbcTemplate jdbc; private final OrganizationAccess access;
    public CalendarController(JdbcTemplate jdbc,OrganizationAccess access){this.jdbc=jdbc;this.access=access;}
    public record Input(@Positive long departmentId,@NotBlank @Size(max=200) String title,@Size(max=2000) String description,
        @Size(max=500) String location,@NotNull LocalDateTime startsAt,@NotNull LocalDateTime endsAt,
        @NotNull @Size(max=200) List<@NotNull @Positive Long> participantIds,String previewToken,Boolean acknowledgeConflicts){}
    public record Cancellation(@NotBlank @Pattern(regexp="[0-9a-fA-F]{16}") String expectedVersion){}
    public record Person(long id,String name,String level,String participationStatus){}
    public record Conflict(long employeeId,String name,Instant startsAt,Instant endsAt){}
    public record Preview(String token,List<Person> participants,List<Conflict> conflicts,Instant startsAt,Instant endsAt){}
    private record Plan(Instant start,Instant end,List<Person> participants,List<Conflict> conflicts,String token){}
    private ResponseStatusException bad(String message){return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);}
    private ResponseStatusException conflict(String message){return new ResponseStatusException(HttpStatus.CONFLICT,message);}
    private void require(boolean condition){access.require(condition);}
    private boolean denied(long user,long dept){return jdbc.queryForObject("SELECT COUNT(*) FROM iam.user_permission_overrides WHERE user_id=? AND permission_code='calendar.events.create' AND effect='DENY' AND(department_id IS NULL OR department_id=?)",Integer.class,user,dept)>0;}
    private boolean leads(Authentication auth,long dept){var u=access.user(auth);return u.employeeId()!=null&&access.member(u.employeeId(),dept)&&jdbc.queryForObject("SELECT COUNT(*) FROM org.work_groups WHERE department_id=? AND leader_employee_id=? AND is_active=1",Integer.class,dept,u.employeeId())>0;}
    private boolean createAllowed(Authentication auth,long dept){var u=access.user(auth);return !denied(u.id(),dept)&&Boolean.TRUE.equals(jdbc.queryForObject("SELECT is_active FROM iam.modules WHERE code='calendar'",Boolean.class))&&jdbc.queryForObject("SELECT COUNT(*) FROM org.departments WHERE id=? AND is_active=1",Integer.class,dept)==1&&(access.administrator(auth)||access.oversees(auth,dept)||access.head(auth,dept)||leads(auth,dept));}
    private boolean employed(long employee){return jdbc.queryForObject("SELECT COUNT(*) FROM hr.employment_periods WHERE employee_id=? AND valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time') AND(valid_to IS NULL OR valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time'))",Integer.class,employee)>0;}
    private int rank(long employee){String level=jdbc.queryForObject("SELECT org.employee_level(?)",String.class,employee);return switch(level){case "OWNER"->4;case "BOARD_MEMBER"->3;case "DEPARTMENT_HEAD"->2;default->jdbc.queryForObject("SELECT COUNT(*) FROM org.work_groups g WHERE g.leader_employee_id=? AND g.is_active=1 AND org.is_current_member(?,g.department_id)=1",Integer.class,employee,employee)>0?1:0;};}
    private boolean lowerInScope(Authentication auth,long employee,long dept){var u=access.user(auth);if(u.role().equals("OWNER"))return rank(employee)<4;
        if(access.oversees(auth,dept)||access.head(auth,dept))return access.member(employee,dept)&&rank(employee)<(u.employeeId()==null?0:rank(u.employeeId()));
        return rank(employee)==0&&jdbc.queryForObject("SELECT COUNT(*) FROM org.work_groups g JOIN org.work_group_members m ON m.group_id=g.id AND m.valid_to IS NULL WHERE g.department_id=? AND g.is_active=1 AND g.leader_employee_id=? AND m.employee_id=?",Integer.class,dept,u.employeeId(),employee)>0;}
    private List<Person> people(Authentication auth,long dept){require(createAllowed(auth,dept));var actor=access.user(auth);boolean broad=access.administrator(auth)||access.oversees(auth,dept)||access.head(auth,dept);
        var rows=jdbc.queryForList("""
            SELECT e.id,e.first_name+N' '+e.last_name AS name,org.employee_level(e.id) AS level
            FROM hr.employees e WHERE EXISTS(SELECT 1 FROM hr.employment_periods ep WHERE ep.employee_id=e.id
            AND ep.valid_from<=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')
            AND(ep.valid_to IS NULL OR ep.valid_to>=CONVERT(date,SYSDATETIMEOFFSET() AT TIME ZONE 'Central European Standard Time')))
            AND (NOT EXISTS(SELECT 1 FROM iam.users u WHERE u.employee_id=e.id) OR EXISTS(SELECT 1 FROM iam.users u WHERE u.employee_id=e.id AND u.is_enabled=1))
            ORDER BY e.last_name,e.first_name,e.id
            """);
        var result=new ArrayList<Person>();for(var row:rows){long id=((Number)row.get("id")).longValue();String level=(String)row.get("level");boolean own=Objects.equals(actor.employeeId(),id);
            boolean superior=level.equals("OWNER")||jdbc.queryForObject("SELECT COUNT(*) FROM iam.users u JOIN org.department_supervision s ON s.board_user_id=u.id WHERE u.employee_id=? AND s.department_id=? AND org.is_board_member(u.id)=1",Integer.class,id,dept)>0||jdbc.queryForObject("SELECT COUNT(*) FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id JOIN iam.roles r ON r.id=ur.role_id WHERE u.employee_id=? AND ur.department_id=? AND r.code='DEPARTMENT_HEAD' AND org.is_current_member(u.employee_id,?)=1",Integer.class,id,dept,dept)>0;
            boolean groupMember=jdbc.queryForObject("SELECT COUNT(*) FROM org.work_groups g JOIN org.work_group_members m ON m.group_id=g.id AND m.valid_to IS NULL WHERE g.leader_employee_id=? AND g.department_id=? AND g.is_active=1 AND m.employee_id=? AND org.is_current_member(?,?)=1",Integer.class,actor.employeeId(),dept,id,id,dept)>0;
            if(access.administrator(auth)||own||superior||(broad&&access.member(id,dept))||groupMember)result.add(new Person(id,(String)row.get("name"),level,own||lowerInScope(auth,id,dept)?"CONFIRMED":"INVITED"));
        }return result;
    }
    @GetMapping("/context") public Map<String,Object> context(Authentication auth){var depts=new ArrayList<Map<String,Object>>();for(var d:jdbc.queryForList("SELECT id,name FROM org.departments WHERE is_active=1 ORDER BY name"))if(createAllowed(auth,((Number)d.get("id")).longValue()))depts.add(d);return Map.of("timeZone",ZONE.getId(),"departments",depts);}
    @GetMapping("/people") public List<Person> candidates(Authentication auth,@RequestParam long departmentId){return people(auth,departmentId);}
    private Instant instant(LocalDateTime time){var offsets=ZONE.getRules().getValidOffsets(time);if(offsets.size()!=1)throw bad("Wybrana godzina nie istnieje lub występuje dwukrotnie przy zmianie czasu. Wybierz jednoznaczną godzinę (Europe/Warsaw).");return time.toInstant(offsets.getFirst());}
    private Plan plan(Authentication auth,Input input,boolean lock){require(createAllowed(auth,input.departmentId()));Instant start=instant(input.startsAt()),end=instant(input.endsAt());if(!end.isAfter(start)||Duration.between(start,end).compareTo(Duration.ofDays(31))>0)throw bad("Koniec musi być późniejszy od początku; wydarzenie może trwać najwyżej 31 dni.");
        var actor=access.user(auth);var ids=new TreeSet<Long>(input.participantIds());if(actor.employeeId()!=null&&employed(actor.employeeId()))ids.add(actor.employeeId());if(ids.isEmpty()||ids.size()>200)throw bad("Wybierz od 1 do 200 uczestników, włącznie z organizatorem.");
        if(lock)for(long id:ids)jdbc.queryForList("SELECT id FROM hr.employees WITH(UPDLOCK,HOLDLOCK) WHERE id=?",id);
        var options=new HashMap<Long,Person>();for(var p:people(auth,input.departmentId()))options.put(p.id(),p);var selected=new ArrayList<Person>();for(long id:ids){var p=options.get(id);require(p!=null);selected.add(p);}
        var conflicts=new ArrayList<Conflict>();var signature=new StringBuilder().append(actor.id()).append('|').append(input.departmentId()).append('|').append(start).append('|').append(end).append('|').append(input.title().strip()).append('|').append(input.description()).append('|').append(input.location());
        for(var p:selected){signature.append('|').append(p.id()).append(':').append(p.participationStatus());for(var row:jdbc.queryForList("SELECT e.id,e.starts_at,e.ends_at,CONVERT(varchar(16),e.version,2) AS version FROM workspace.calendar_events e JOIN workspace.calendar_participants p ON p.event_id=e.id WHERE p.employee_id=? AND p.participation_status='CONFIRMED' AND e.status='ACTIVE' AND e.starts_at<? AND e.ends_at>? ORDER BY e.id",p.id(),utc(end),utc(start))){Instant a=((java.sql.Timestamp)row.get("starts_at")).toLocalDateTime().toInstant(ZoneOffset.UTC),b=((java.sql.Timestamp)row.get("ends_at")).toLocalDateTime().toInstant(ZoneOffset.UTC);conflicts.add(new Conflict(p.id(),p.name(),a,b));signature.append('|').append(p.id()).append(':').append(row.get("id")).append(':').append(row.get("version"));}}
        require(createAllowed(auth,input.departmentId()));try{return new Plan(start,end,selected,conflicts,HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(signature.toString().getBytes(StandardCharsets.UTF_8))));}catch(java.security.NoSuchAlgorithmException ex){throw new IllegalStateException(ex);}
    }
    private java.sql.Timestamp utc(Instant time){return java.sql.Timestamp.valueOf(LocalDateTime.ofInstant(time,ZoneOffset.UTC));}
    @PostMapping("/preview") public Preview preview(Authentication auth,@Valid @RequestBody Input input){var p=plan(auth,input,false);return new Preview(p.token(),p.participants(),p.conflicts(),p.start(),p.end());}
    @PostMapping("/events") @Transactional public Map<String,Object> create(Authentication auth,@Valid @RequestBody Input input){var p=plan(auth,input,true);if(!p.token().equals(input.previewToken()))throw conflict("Zmienił się termin, zakres uczestników lub ich dostępność. Sprawdź wydarzenie ponownie.");if(!p.conflicts().isEmpty()&&!Boolean.TRUE.equals(input.acknowledgeConflicts()))throw conflict("Uczestnicy mają inne spotkania. Sprawdź konflikty i potwierdź zapis mimo kolizji.");var u=access.user(auth);
        long id=jdbc.queryForObject("INSERT workspace.calendar_events(department_id,created_by,title,description,location,starts_at,ends_at) OUTPUT INSERTED.id VALUES(?,?,?,?,?,?,?)",Long.class,input.departmentId(),u.id(),input.title().strip(),input.description(),input.location(),utc(p.start()),utc(p.end()));
        for(var person:p.participants())jdbc.update("INSERT workspace.calendar_participants(event_id,employee_id,participation_status) VALUES(?,?,?)",id,person.id(),person.participationStatus());
        jdbc.update("INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(?,'calendar.create','calendar_event',?,?)",u.id(),Long.toString(id),"{\"conflictsAcknowledged\":"+Boolean.TRUE.equals(input.acknowledgeConflicts())+",\"conflictCount\":"+p.conflicts().size()+"}");return detail(auth,id);
    }
    private String visibleSql(){return "(e.created_by=? OR ?=1 OR EXISTS(SELECT 1 FROM workspace.calendar_participants p WHERE p.event_id=e.id AND p.employee_id=?))";}
    private Object[] visibility(Authentication auth){var u=access.user(auth);return new Object[]{u.id(),access.administrator(auth),u.employeeId()};}
    private Map<String,Object> summary(Map<String,Object> row){var r=new LinkedHashMap<String,Object>();r.put("id",row.get("id"));r.put("title",row.get("title"));r.put("startsAt",((java.sql.Timestamp)row.get("starts_at")).toLocalDateTime().toInstant(ZoneOffset.UTC));r.put("endsAt",((java.sql.Timestamp)row.get("ends_at")).toLocalDateTime().toInstant(ZoneOffset.UTC));r.put("status",row.get("status"));r.put("version",HexFormat.of().formatHex((byte[])row.get("version")));return r;}
    @GetMapping("/events") public List<Map<String,Object>> events(Authentication auth,@RequestParam LocalDate from,@RequestParam LocalDate to){long days=ChronoUnit.DAYS.between(from,to);if(days<1||days>42)throw bad("Wybierz zakres od 1 do 42 dni.");var args=new ArrayList<Object>(Arrays.asList(visibility(auth)));args.add(utc(to.atStartOfDay(ZONE).toInstant()));args.add(utc(from.atStartOfDay(ZONE).toInstant()));return jdbc.queryForList("SELECT e.* FROM workspace.calendar_events e WHERE "+visibleSql()+" AND e.status='ACTIVE' AND e.starts_at<? AND e.ends_at>? ORDER BY e.starts_at,e.id",args.toArray()).stream().map(this::summary).toList();}
    @GetMapping("/next") public Map<String,Object> next(Authentication auth){var args=new ArrayList<Object>(Arrays.asList(visibility(auth)));args.add(utc(Instant.now()));var rows=jdbc.queryForList("SELECT TOP(1) e.id FROM workspace.calendar_events e WHERE "+visibleSql()+" AND e.status='ACTIVE' AND e.ends_at>? ORDER BY e.starts_at,e.id",args.toArray());var result=new LinkedHashMap<String,Object>();result.put("event",rows.isEmpty()?null:detail(auth,((Number)rows.getFirst().get("id")).longValue()));return result;}
    @GetMapping("/events/{id}") public Map<String,Object> detail(Authentication auth,@PathVariable long id){var args=new ArrayList<Object>();args.add(id);args.addAll(Arrays.asList(visibility(auth)));var rows=jdbc.queryForList("SELECT e.*,u.display_name AS organizer,d.name AS department FROM workspace.calendar_events e JOIN iam.users u ON u.id=e.created_by LEFT JOIN org.departments d ON d.id=e.department_id WHERE e.id=? AND "+visibleSql(),args.toArray());if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND);var row=rows.getFirst();var result=summary(row);result.put("description",row.get("description"));result.put("location",row.get("location"));result.put("department",row.get("department"));result.put("organizer",row.get("organizer"));result.put("canCancel",row.get("status").equals("ACTIVE")&&(((Number)row.get("created_by")).longValue()==access.user(auth).id()||access.administrator(auth)));result.put("participants",jdbc.queryForList("SELECT e.id,e.first_name+N' '+e.last_name AS name,p.participation_status AS participationStatus FROM workspace.calendar_participants p JOIN hr.employees e ON e.id=p.employee_id WHERE p.event_id=? ORDER BY e.last_name,e.first_name,e.id",id));return result;}
    @PostMapping("/events/{id}/cancel") @Transactional public void cancel(Authentication auth,@PathVariable long id,@Valid @RequestBody Cancellation input){var dto=detail(auth,id);require(Boolean.TRUE.equals(dto.get("canCancel")));int changed=jdbc.update("UPDATE workspace.calendar_events SET status='CANCELLED' WHERE id=? AND status='ACTIVE' AND version=?",id,HexFormat.of().parseHex(input.expectedVersion()));if(changed!=1)throw conflict("Wydarzenie zostało już zmienione. Odśwież szczegóły.");jdbc.update("INSERT audit.events(actor_user_id,action,entity_type,entity_id) VALUES(?,'calendar.cancel','calendar_event',?)",access.user(auth).id(),Long.toString(id));}
}
