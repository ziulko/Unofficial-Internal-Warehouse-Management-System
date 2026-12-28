import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
import { organizationLabels } from '@/features/organization/OrganizationPage';

interface Summary {
  id: number;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  version: string;
}
interface Person {
  id: number;
  name: string;
  level?: string;
  participationStatus: string;
}
interface EventDetail extends Summary {
  description: string | null;
  location: string | null;
  department: string;
  organizer: string;
  canCancel: boolean;
  participants: Person[];
}
interface Context {
  timeZone: string;
  departments: { id: number; name: string }[];
}
interface Preview {
  token: string;
  startsAt: string;
  endsAt: string;
  participants: Person[];
  conflicts: { employeeId: number; name: string; startsAt: string; endsAt: string }[];
}
const ZONE = 'Europe/Warsaw',
  HOUR = 56;
const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('pl-PL', {
  timeZone: ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const fullFormatter = new Intl.DateTimeFormat('pl-PL', {
  timeZone: ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/**
 * Zamieniam chwilę na klucz dnia w strefie Europe/Warsaw.
 * @param date data używana przez operację
 * @returns data YYYY-MM-DD odpowiadająca tej chwili w strefie kalendarza
 */
function key(date: Date) {
  return dateFormatter.format(date);
}
/**
 * Przesuwam dzień YYYY-MM-DD o n dni, wykonując obliczenie na południu UTC.
 * @param day dzień kalendarza
 * @param n liczba używana do obliczenia lub formatowania
 * @returns przesunięta data YYYY-MM-DD; ujemne n cofa datę
 */
function add(day: string, n: number) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/**
 * Wyznaczam poniedziałek tygodnia zawierającego wskazany dzień.
 * @param day dzień kalendarza
 * @returns data poniedziałku w formacie YYYY-MM-DD
 */
function monday(day: string) {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return add(day, -((weekday + 6) % 7));
}
/**
 * Odczytuję godzinę i minutę chwili w Europe/Warsaw i przeliczam je na pozycję w siatce dnia.
 * @param iso data w formacie ISO
 * @returns liczba minut od północy w strefie kalendarza
 */
function minutes(iso: string) {
  const parts = timeFormatter.format(new Date(iso)).split(':').map(Number);
  return parts[0] * 60 + parts[1];
}
/**
 * Formatuję początek i koniec konkretnego wydarzenia w strefie Europe/Warsaw.
 * @param event zdarzenie aplikacji lub interfejsu
 * @returns opis obu dat i godzin wydarzenia w polskiej lokalizacji
 */
function range(event: Summary) {
  return `${fullFormatter.format(new Date(event.startsAt))} - ${fullFormatter.format(new Date(event.endsAt))}`;
}
interface Segment {
  event: Summary;
  start: number;
  end: number;
  lane: number;
  lanes: number;
}
/**
 * Dzielę wydarzenia na fragmenty widoczne w siatce kalendarza.
 * @param events wydarzenia kalendarza
 * @param day dzień kalendarza
 * @returns przygotowana wartość items
 */
function segments(events: Summary[], day: string) {
  const items: Segment[] = events
    .flatMap((event) => {
      const startKey = key(new Date(event.startsAt)),
        endKey = key(new Date(event.endsAt));
      if (startKey > day || endKey < day || (endKey === day && minutes(event.endsAt) === 0)) {
        return [];
      }
      return [
        {
          event,
          start: startKey < day ? 0 : minutes(event.startsAt),
          end: endKey > day ? 1440 : minutes(event.endsAt),
          lane: 0,
          lanes: 1,
        },
      ];
    })
    .sort((a, b) => a.start - b.start || b.end - a.end || a.event.id - b.event.id);
  let cluster: Segment[] = [],
    ends: number[] = [],
    until = -1;
  /**
   * Kończę przetwarzanie operacji i zapisuję jej wynik.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function finish() {
    for (const s of cluster) {
      s.lanes = ends.length;
    }
    cluster = [];
    ends = [];
  }
  for (const s of items) {
    if (s.start >= until) {
      finish();
      until = -1;
    }
    let lane = ends.findIndex((end) => end <= s.start);
    if (lane < 0) {
      lane = ends.length;
    }
    s.lane = lane;
    ends[lane] = s.end;
    cluster.push(s);
    until = Math.max(until, s.end);
  }
  finish();
  return items;
}
/**
 * Buduję widok wydarzeń kalendarza i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola initialEvent.
 * @returns elementy React składające się na opisany widok
 */
export function CalendarPage({ initialEvent }: { initialEvent?: number }) {
  const [now, setNow] = useState(() => new Date()),
    [week, setWeek] = useState(() => monday(key(new Date()))),
    [events, setEvents] = useState<Summary[]>([]),
    [context, setContext] = useState<Context | null>(null),
    [selected, setSelected] = useState<EventDetail | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false),
    [dept, setDept] = useState(''),
    [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [location, setLocation] = useState(''),
    [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [people, setPeople] = useState<Person[]>([]),
    [peopleLoading, setPeopleLoading] = useState(false),
    [ids, setIds] = useState<number[]>([]),
    [search, setSearch] = useState(''),
    [preview, setPreview] = useState<Preview | null>(null),
    [ack, setAck] = useState(false),
    [pending, setPending] = useState(false),
    [notice, setNotice] = useState(''),
    [detailLoading, setDetailLoading] = useState(false);
  const scroll = useRef<HTMLDivElement>(null),
    detailRequest = useRef(0);
  useEffect(() => {
    if (!initialEvent) {
      return;
    }
    let active = true;
    setDetailLoading(true);
    api<EventDetail>('/calendar/events/' + initialEvent)
      .then((d) => {
        if (active) {
          setSelected(d);
          setWeek(monday(key(new Date(d.startsAt))));
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) {
          setDetailLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [initialEvent]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([
      api<Context>('/calendar/context'),
      api<{ event: EventDetail | null }>('/calendar/next'),
    ])
      .then(([c, n]) => {
        if (active) {
          setContext(c);
          setDept(String(c.departments[0]?.id || ''));
          if (!initialEvent) {
            setSelected(n.event);
          }
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [initialEvent]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    api<Summary[]>(`/calendar/events?from=${week}&to=${add(week, 7)}`)
      .then((data) => {
        if (active) {
          setEvents(data);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [week, revision]);
  useEffect(() => {
    scroll.current?.scrollTo({ top: 7 * HOUR });
  }, []);
  useEffect(() => {
    let active = true;
    setPeople([]);
    setIds([]);
    setPreview(null);
    setAck(false);
    if (creating && dept) {
      setPeopleLoading(true);
      api<Person[]>('/calendar/people?departmentId=' + dept)
        .then((p) => {
          if (active) {
            setPeople(p);
          }
        })
        .catch((e) => {
          if (active) {
            setError(e.message);
          }
        })
        .finally(() => {
          if (active) {
            setPeopleLoading(false);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [creating, dept]);
  useEffect(() => {
    setPreview(null);
    setAck(false);
  }, [dept, title, description, location, start, end, ids]);
  /**
   * Otwieram formularz.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function openForm() {
    setError('');
    setNotice('');
    setCreating(true);
    setPreview(null);
    setAck(false);
    setTitle('');
    setDescription('');
    setLocation('');
    setSearch('');
    setIds([]);
    const day = key(now) >= week && key(now) < add(week, 7) ? key(now) : week;
    setStart(day + 'T09:00');
    setEnd(day + 'T10:00');
  }
  /**
   * Wybieram wpis i wczytuję dane potrzebne do jego obsługi.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function choose(event: Summary) {
    const request = ++detailRequest.current;
    setDetailLoading(true);
    setError('');
    try {
      const data = await api<EventDetail>('/calendar/events/' + event.id);
      if (request === detailRequest.current) {
        setSelected(data);
      }
    } catch (e) {
      if (request === detailRequest.current) {
        setError(e instanceof Error ? e.message : 'Nie udało się pobrać szczegółów.');
      }
    } finally {
      if (request === detailRequest.current) {
        setDetailLoading(false);
      }
    }
  }
  /**
   * Składam dane formularza wydarzenia z wybranym działem, czasem i uczestnikami; pusty opis i miejsce zamieniam na null.
   * Nie przyjmuję argumentów.
   * @returns obiekt departmentId, title, description, location, startsAt, endsAt i participantIds do podglądu lub zapisu wydarzenia
   */
  const input = () => ({
    departmentId: Number(dept),
    title,
    description: description || null,
    location: location || null,
    startsAt: start,
    endsAt: end,
    participantIds: ids,
  });
  /**
   * Przygotowuję dane do sprawdzenia wydarzeń kalendarza.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function review(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError('');
    setPreview(null);
    setAck(false);
    try {
      setPreview(await mutate<Preview>('/calendar/preview', input()));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się sprawdzić terminu.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Zapisuję zmiany wydarzeń kalendarza.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function save() {
    if (!preview) {
      return;
    }
    setPending(true);
    setError('');
    try {
      const event = await mutate<EventDetail>('/calendar/events', {
        ...input(),
        previewToken: preview.token,
        acknowledgeConflicts: ack,
      });
      detailRequest.current++;
      setDetailLoading(false);
      setSelected(event);
      setCreating(false);
      setRevision((r) => r + 1);
      setWeek(monday(key(new Date(event.startsAt))));
      setNotice(
        'Zapisano wydarzenie. Zaproszone osoby nie są automatycznie potwierdzonymi uczestnikami.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
      setPreview(null);
      setAck(false);
    } finally {
      setPending(false);
    }
  }
  /**
   * Anuluję operację dotyczącą wydarzeń kalendarza.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function cancel() {
    if (!selected) {
      return;
    }
    setPending(true);
    setError('');
    try {
      await mutate('/calendar/events/' + selected.id + '/cancel', {
        expectedVersion: selected.version,
      });
      detailRequest.current++;
      setSelected(null);
      setDetailLoading(false);
      setRevision((r) => r + 1);
      setNotice('Anulowano wydarzenie. Historia i lista uczestników zostały zachowane.');
      const next = await api<{ event: EventDetail | null }>('/calendar/next');
      setSelected(next.event);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się anulować.');
    } finally {
      setPending(false);
    }
  }
  const days = Array.from({ length: 7 }, (_, i) => add(week, i)),
    today = key(now),
    currentMinute = minutes(now.toISOString());
  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">SPOTKANIA I WSPÓLNE TERMINY</p>
          <h1>Kalendarz</h1>
        </div>
        {!!context?.departments.length && (
          <button className="primary-button" disabled={pending} onClick={openForm}>
            + Nowe wydarzenie
          </button>
        )}
      </div>
      <p className="muted">
        Widok tygodnia · godziny w strefie Europe/Warsaw. Kliknij wydarzenie, aby zobaczyć jego
        pełne dane.
      </p>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {displayText(notice)}
        </p>
      )}
      {context?.departments.length === 0 && (
        <p className="muted">
          Możesz przeglądać swoje wydarzenia i zaproszenia. Tworzenie jest dostępne dla aktywnych
          liderów grup, szefów działów, nadzorującego zarządu, właściciela i pełnego administratora.
        </p>
      )}
      {creating && (
        <section className="panel calendar-create">
          <div className="section-heading">
            <h2>Nowe wydarzenie</h2>
            <button
              className="secondary-button"
              disabled={pending}
              onClick={() => setCreating(false)}
            >
              Zamknij formularz
            </button>
          </div>
          <form onSubmit={review}>
            <fieldset disabled={pending}>
              <div className="form-grid">
                <label>
                  Tytuł *
                  <input
                    required
                    maxLength={200}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Dział organizujący *
                  <select required value={dept} onChange={(e) => setDept(e.target.value)}>
                    {context?.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {displayText(d.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Początek *
                  <input
                    required
                    type="datetime-local"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label>
                  Koniec *
                  <input
                    required
                    type="datetime-local"
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
                <label>
                  Miejsce / link
                  <input
                    maxLength={500}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </label>
                <label>
                  Opis
                  <textarea
                    maxLength={2000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              </div>
              <h3>Uczestnicy</h3>
              <p className="muted">
                Organizator dołączy automatycznie, jeśli ma aktualną kartę pracownika. Osoby
                podległe będą potwierdzone; przełożeni i osoby na równym poziomie - zaproszeni.
                Obsługę przyjmowania zaproszeń dodamy później.
              </p>
              <label className="calendar-person-search">
                Szukaj osoby
                <input
                  type="search"
                  placeholder="Imię lub nazwisko"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              {peopleLoading ? (
                <p role="status">Ładowanie osób…</p>
              ) : (
                <div className="calendar-people">
                  {people.map((p) => (
                    <label
                      key={p.id}
                      hidden={
                        !p.name.toLocaleLowerCase('pl').includes(search.toLocaleLowerCase('pl'))
                      }
                    >
                      <input
                        type="checkbox"
                        checked={ids.includes(p.id)}
                        onChange={(e) =>
                          setIds((old) =>
                            e.target.checked ? [...old, p.id] : old.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span>
                        <strong>{displayText(p.name)}</strong>
                        <small>
                          {organizationLabels[p.level || ''] || 'Pracownik'} ·{' '}
                          {p.participationStatus === 'INVITED'
                            ? 'Zaproszenie'
                            : 'Potwierdzony udział'}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <div className="actions">
              <button className="secondary-button" disabled={pending || peopleLoading}>
                Sprawdź uczestników i termin
              </button>
            </div>
          </form>
          {preview && (
            <div className="calendar-preview" aria-label="Podsumowanie wydarzenia">
              <h3>Sprawdzone wydarzenie</h3>
              <p>
                {displayText(fullFormatter.format(new Date(preview.startsAt)))} -{' '}
                {displayText(fullFormatter.format(new Date(preview.endsAt)))}
              </p>
              <p>
                Potwierdzony udział:{' '}
                {displayText(
                  preview.participants.filter((p) => p.participationStatus === 'CONFIRMED').length,
                )}{' '}
                · Zaproszenia:{' '}
                {displayText(
                  preview.participants.filter((p) => p.participationStatus === 'INVITED').length,
                )}
              </p>
              {preview.conflicts.length > 0 ? (
                <div className="warning-banner">
                  <h3>Kolizja terminów</h3>
                  <p>
                    Poniższe osoby mają już spotkanie w tym czasie. Ustal z nimi szczegóły lub
                    wybierz inny termin.
                  </p>
                  <ul>
                    {preview.conflicts.map((c, i) => (
                      <li key={i}>
                        <strong>{displayText(c.name)}</strong> ·{' '}
                        {fullFormatter.format(new Date(c.startsAt))} -{' '}
                        {fullFormatter.format(new Date(c.endsAt))}
                      </li>
                    ))}
                  </ul>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => setAck(e.target.checked)}
                    />
                    Rozumiem konflikt i chcę zapisać wydarzenie mimo kolizji.
                  </label>
                </div>
              ) : (
                <p className="form-success">
                  Brak kolizji z potwierdzonymi spotkaniami uczestników.
                </p>
              )}
              <div className="actions">
                <button
                  className="primary-button"
                  disabled={pending || (preview.conflicts.length > 0 && !ack)}
                  onClick={save}
                >
                  Zapisz wydarzenie
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      <div className="calendar-toolbar">
        <div className="actions">
          <button
            className="secondary-button"
            aria-label="Poprzedni tydzień"
            onClick={() => setWeek(add(week, -7))}
          >
            ←
          </button>
          <button className="secondary-button" onClick={() => setWeek(monday(today))}>
            Dzisiaj
          </button>
          <button
            className="secondary-button"
            aria-label="Następny tydzień"
            onClick={() => setWeek(add(week, 7))}
          >
            →
          </button>
        </div>
        <h2>
          {new Intl.DateTimeFormat('pl-PL', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(week + 'T12:00Z'))}{' '}
          -{' '}
          {new Intl.DateTimeFormat('pl-PL', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(add(week, 6) + 'T12:00Z'))}
        </h2>
        <span role="status" className="muted">
          {loading ? 'Ładowanie…' : `Wydarzenia: ${events.length}`}
        </span>
      </div>
      <div className="calendar-layout">
        <section className="calendar-week" aria-label="Kalendarz tygodniowy">
          <div className="calendar-scroll" ref={scroll}>
            <div className="calendar-day-head">
              <div className="calendar-hour-head">GODZ.</div>
              {days.map((day) => (
                <div key={day} className={day === today ? 'is-today' : ''}>
                  <span>
                    {new Intl.DateTimeFormat('pl-PL', { weekday: 'short', timeZone: 'UTC' }).format(
                      new Date(day + 'T12:00Z'),
                    )}
                  </span>
                  <strong>{day.slice(8)}</strong>
                  <small>
                    {new Intl.DateTimeFormat('pl-PL', { month: 'short', timeZone: 'UTC' }).format(
                      new Date(day + 'T12:00Z'),
                    )}
                  </small>
                </div>
              ))}
            </div>
            <div className="calendar-hours-grid" style={{ height: 24 * HOUR }}>
              <div className="calendar-hour-axis">
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} style={{ top: h * HOUR }}>
                    {String(h).padStart(2, '0')}:00
                  </span>
                ))}
              </div>
              {days.map((day) => (
                <div
                  key={day}
                  className={`calendar-day-column${day === today ? ' is-today' : ''}`}
                  aria-label={displayText(day)}
                >
                  {segments(events, day).map((s) => (
                    <button
                      key={s.event.id}
                      className={`calendar-event${selected?.id === s.event.id ? ' selected' : ''}`}
                      aria-pressed={selected?.id === s.event.id}
                      aria-label={displayText(`${s.event.title}, ${range(s.event)}`)}
                      title={displayText(`${s.event.title}\n${range(s.event)}`)}
                      onClick={() => void choose(s.event)}
                      style={{
                        top: (s.start / 60) * HOUR,
                        height: Math.max(23, ((s.end - s.start) / 60) * HOUR - 3),
                        left: `calc(${(s.lane / s.lanes) * 100}% + 3px)`,
                        width: `calc(${100 / s.lanes}% - 6px)`,
                      }}
                    >
                      <strong>{displayText(s.event.title)}</strong>
                      <span>
                        {s.start === 0 ? '00:00' : timeFormatter.format(new Date(s.event.startsAt))}
                        -{s.end === 1440 ? '24:00' : timeFormatter.format(new Date(s.event.endsAt))}
                      </span>
                    </button>
                  ))}
                  {day === today && (
                    <div
                      className="calendar-now"
                      style={{ top: (currentMinute / 60) * HOUR }}
                      aria-label="Aktualna godzina"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
          {!loading && events.length === 0 && (
            <p className="calendar-empty">Brak wydarzeń w tym tygodniu.</p>
          )}
        </section>
        <aside
          className="calendar-detail panel"
          aria-label="Szczegóły wydarzenia"
          aria-busy={detailLoading}
        >
          <p className="eyebrow">
            {detailLoading ? 'ŁADOWANIE SZCZEGÓŁÓW' : 'SZCZEGÓŁY WYDARZENIA'}
          </p>
          {selected ? (
            <>
              <h2>{displayText(selected.title)}</h2>
              <p className="calendar-detail-time">{range(selected)}</p>
              <dl className="calendar-detail-data">
                <dt>Miejsce</dt>
                <dd>{selected.location || 'Nie podano'}</dd>
                <dt>Organizator</dt>
                <dd>{selected.organizer}</dd>
                <dt>Dział organizujący</dt>
                <dd>{displayText(selected.department)}</dd>
                <dt>Opis</dt>
                <dd>{displayText(selected.description || 'Brak dodatkowego opisu.')}</dd>
              </dl>
              <h3>Uczestnicy · {selected.participants.length}</h3>
              <ul className="calendar-participants">
                {selected.participants.map((p) => (
                  <li key={p.id}>
                    <span>{displayText(p.name)}</span>
                    <small
                      className={p.participationStatus === 'INVITED' ? 'calendar-invited' : ''}
                    >
                      {p.participationStatus === 'INVITED'
                        ? 'Zaproszony · oczekuje'
                        : 'Potwierdzony'}
                    </small>
                  </li>
                ))}
              </ul>
              {selected.participants.some((p) => p.participationStatus === 'INVITED') && (
                <p className="muted">
                  Przyjmowanie zaproszeń będzie dostępne w kolejnym etapie. Zaproszenie nie
                  rezerwuje potwierdzonego terminu.
                </p>
              )}
              {selected.canCancel && (
                <button
                  className="secondary-button"
                  disabled={pending || detailLoading}
                  onClick={cancel}
                >
                  Anuluj wydarzenie
                </button>
              )}
            </>
          ) : (
            <>
              <h2>Twój plan dnia</h2>
              <p className="muted">
                Brak bieżących i nadchodzących wydarzeń. Kliknij wpis w kalendarzu, aby otworzyć
                jego szczegóły.
              </p>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
