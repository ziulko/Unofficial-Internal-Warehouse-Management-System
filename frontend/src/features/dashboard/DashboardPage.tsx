import { displayText } from '@/lib/displayText';
import { useEffect, useState, type ReactNode } from 'react';
import { Notifications } from '@/features/notifications/Notifications';
import { api, ApiError } from '@/lib/api';
import { Icon } from '@/components/ui/Icon';
import { type Layout, labels, icons } from './dashboardLayout';
import type { SessionUser } from '@/features/identity/auth';
/**
 * Przekazuję do aplikacji żądanie otwarcia wybranej zakładki.
 * @param section sekcja widoku
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function navigate(section: string) {
  window.dispatchEvent(new CustomEvent('dashboard-navigate', { detail: section }));
}
/**
 * Formatuję termin kafelka w Europe/Warsaw; brak oznaczenia strefy w wejściu traktuję jako UTC.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns polski opis daty i godziny z nazwą miesiąca
 */
function when(value: string) {
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + 'Z').toLocaleString(
    'pl-PL',
    {
      timeZone: 'Europe/Warsaw',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    },
  );
}
/**
 * Wczytuję dane kafelka i odświeżam je wraz ze stanem ładowania, błędem i czasem aktualizacji.
 * @param path ścieżka pliku lub adres zasobu
 * @returns dane, stan ładowania, błąd, funkcja odświeżenia i czas aktualizacji
 */
function useLive<T>(path: string) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [updated, setUpdated] = useState<Date | null>(null),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true,
      busy = false;
    const controller = new AbortController();
    setData(null);
    setLoading(true);
    /**
     * Wczytuję dane kafelków pulpitu.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończenia operacji
     */
    async function load() {
      if (busy) {
        return;
      }
      busy = true;
      try {
        const d = await api<T>(path, { signal: controller.signal });
        if (active) {
          setData(d);
          setError('');
          setUpdated(new Date());
        }
      } catch (e) {
        if (active) {
          if (e instanceof ApiError && e.status === 403) {
            setData(null);
            setError('Brak dostępu do danych tego modułu.');
          } else {
            setError('Nie udało się odświeżyć danych. Spróbuj ponownie.');
          }
        }
      } finally {
        busy = false;
        if (active) {
          setLoading(false);
        }
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void load();
      }
    }, 30000);
    /**
     * Sprawdzam widoczność kafelków pulpitu.
     * Nie przyjmuję argumentów.
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const visible = () => {
      if (!document.hidden) {
        void load();
      }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [path, revision]);
  return { data, error, loading, updated, refresh: () => setRevision((r) => r + 1) };
}
/**
 * Pokazuję ładowanie, błąd albo zawartość kafelka i udostępniam jego odświeżenie.
 * Dane wejściowe: pola error, loading, refresh, updated, children.
 * @returns elementy React składające się na opisany widok
 */
function LiveState({
  error,
  loading,
  refresh,
  updated,
  children,
}: {
  error: string;
  loading: boolean;
  refresh: () => void;
  updated: Date | null;
  children: ReactNode;
}) {
  return (
    <>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      {loading ? <p role="status">Ładowanie danych…</p> : children}
      <div className="dashboard-live-footer">
        <small className="muted">
          {updated
            ? 'Aktualizacja: ' + updated.toLocaleTimeString('pl-PL')
            : 'Dane nie zostały pobrane'}
        </small>
        <button className="secondary-button" disabled={loading} onClick={refresh}>
          Odśwież
        </button>
      </div>
    </>
  );
}
interface Place {
  id: number;
  name: string;
  warehouse: string;
}
interface Warehouse {
  materials?: { id: number; name: string; sku: string; quantity: number; unit: string }[];
  materialCount?: number;
  locations: Place[];
  locationId?: number;
  lowCount?: number;
  tools?: { total: number; available: number; issued: number; attention: number };
  lowStock?: {
    id: number;
    name: string;
    sku: string;
    unit: string;
    warehouseQuantity: number;
    minimum: number;
    incoming: number;
  }[];
}
/**
 * Buduję widok kafelków pulpitu i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
function WarehouseTile() {
  const [place, setPlace] = useState('');
  const live = useLive<Warehouse>('/dashboard/warehouse' + (place ? '?locationId=' + place : ''));
  const d = live.data;
  return (
    <LiveState {...live}>
      {d &&
        (!d.locations.length ? (
          <p className="empty-state">
            Nie masz dostępu do stanów magazynowych żadnego aktywnego sektora.
          </p>
        ) : (
          <>
            <label>
              Magazyn i sektor
              <select
                value={place || String(d.locationId)}
                onChange={(e) => setPlace(e.target.value)}
              >
                {d.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.warehouse} · {displayText(l.name)}
                  </option>
                ))}
              </select>
            </label>
            <div className="dashboard-metrics">
              <div>
                <strong>{d.tools?.available}</strong>
                <span>Narzędzia dostępne</span>
              </div>
              <div>
                <strong>{d.tools?.issued}</strong>
                <span>Wydane</span>
              </div>
              <div>
                <strong>{d.tools?.attention}</strong>
                <span>Wymagają uwagi</span>
              </div>
            </div>
            <details className="dashboard-stock-details">
              <summary>
                Materiały w sektorze <span>{d.materialCount}</span>
              </summary>
              {d.materials?.length ? (
                <ul className="dashboard-list">
                  {d.materials.map((m) => (
                    <li key={m.id}>
                      <strong>{displayText(m.name)}</strong>
                      <small>
                        {m.quantity.toLocaleString('pl-PL')} {m.unit} · {m.sku}
                      </small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Brak materiałów z dodatnim stanem w tym sektorze.</p>
              )}
              <small className="muted">Do 5 pozycji materiałowych. Pełny wykaz w magazynie.</small>
            </details>
            <p>
              <strong>{d.lowCount}</strong> produktów na poziomie minimum lub poniżej - w całej
              wybranej hali.
            </p>
            {d.lowStock?.length ? (
              <ul className="dashboard-list">
                {d.lowStock.map((p) => (
                  <li key={p.id}>
                    <strong>{displayText(p.name)}</strong>
                    <small>
                      {p.warehouseQuantity} {p.unit} · minimum {p.minimum} · zamówiono {p.incoming}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Brak alertów minimalnego stanu.</p>
            )}
            <small className="muted">
              Liczby narzędzi dotyczą wybranego sektora. Pokazujemy do 5 alertów.
            </small>
            <button className="primary-button" onClick={() => navigate('Magazyn')}>
              Otwórz magazyn
            </button>
          </>
        ))}
    </LiveState>
  );
}
interface Channel {
  id: number;
  name: string;
  kind: string;
  unread: number;
  preview: string | null;
  lastActivity: string;
}
/**
 * Buduję widok kafelków pulpitu i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
function MessagesTile() {
  const live = useLive<Channel[]>('/chat/channels');
  const list = live.data;
  return (
    <LiveState {...live}>
      {list && (
        <>
          <p>
            <strong>{list.reduce((sum, c) => sum + c.unread, 0)}</strong> nieprzeczytanych
            wiadomości · {list.length} rozmów
          </p>
          {list.length ? (
            <ul className="dashboard-list">
              {list.slice(0, 4).map((c) => (
                <li key={c.id}>
                  <button
                    className="dashboard-link"
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent('open-chat-channel', { detail: c.id }))
                    }
                  >
                    <strong>
                      {displayText(c.name)}
                      {c.unread > 0 && <b className="chat-unread">{c.unread}</b>}
                    </strong>
                    <span>{displayText(c.preview || 'Rozpocznij rozmowę')}</span>
                    <small>{when(c.lastActivity)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">Nie masz jeszcze rozmów. Rozpocznij nową w komunikatorze.</p>
          )}
          <button className="primary-button" onClick={() => navigate('Komunikacja')}>
            Otwórz komunikator
          </button>
        </>
      )}
    </LiveState>
  );
}
interface CalendarEvent {
  id: number;
  title: string;
  startsAt: string;
  endsAt: string;
  location?: string | null;
  organizer?: string;
  participants?: { name: string }[];
}
/**
 * Buduję widok kafelków pulpitu i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
function CalendarTile() {
  const live = useLive<{ event: CalendarEvent | null }>('/calendar/next');
  const event = live.data?.event;
  return (
    <LiveState {...live}>
      {live.data &&
        (event ? (
          <>
            <span className="badge">
              {new Date(event.startsAt).getTime() <= Date.now()
                ? 'TRWA TERAZ'
                : 'NAJBLIŻSZE WYDARZENIE'}
            </span>
            <h3>{displayText(event.title)}</h3>
            <p>
              {when(event.startsAt)}
              <br />
              do {when(event.endsAt)}
            </p>
            {event.location && <p>Miejsce: {event.location}</p>}
            <p className="muted">
              Organizator: {event.organizer}
              <br />
              {event.participants?.length || 0} uczestników
            </p>
            <button
              className="primary-button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('open-calendar-event', { detail: event.id }))
              }
            >
              Szczegóły w kalendarzu
            </button>
          </>
        ) : (
          <>
            <p className="empty-state">
              Brak bieżących i nadchodzących wydarzeń, do których masz dostęp.
            </p>
            <button className="primary-button" onClick={() => navigate('Kalendarz')}>
              Otwórz kalendarz
            </button>
          </>
        ))}
    </LiveState>
  );
}
/**
 * Buduję widok kafelków pulpitu i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola user.
 * @returns elementy React składające się na opisany widok
 */
export function DashboardPage({ user }: { user: SessionUser }) {
  const [layout, setLayout] = useState<Layout | null>(null),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    api<Layout>('/dashboard/layout')
      .then((d) => {
        if (active) {
          setLayout(d);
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
  }, [revision]);
  const now = new Date(),
    hour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Warsaw',
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(now),
    );
  const greeting = hour < 18 ? 'Dzień dobry' : 'Dobry wieczór',
    first = user.displayName.trim().split(/\s+/)[0];
  const descriptions = {
    notifications: 'Twoja skrzynka',
    warehouse: 'Zasoby i dostępność',
    messages: 'Rozmowy zespołu',
    calendar: 'Twój harmonogram',
  };
  return (
    <div className="dashboard-stage">
      <div className="dashboard-page-top">
        <span className="section-kicker">PRZEGLĄD DNIA</span>
        <span className="dashboard-today">
          <Icon name="calendar" />
          {now.toLocaleDateString('pl-PL', {
            timeZone: 'Europe/Warsaw',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </span>
      </div>
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy">
          <span className="hero-status">
            <i />
            Twoja przestrzeń pracy
          </span>
          <h1>
            {greeting}, {first}.
          </h1>
          <p>
            Dobry plan. Sprawny zespół.
            <br />
            Wszystko, czego potrzebujesz, pod ręką.
          </p>
          <button className="hero-button" onClick={() => navigate('Kalendarz')}>
            Zobacz swój kalendarz <span aria-hidden="true">↗</span>
          </button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="hero-orbit" />
          <div className="hero-art-card">
            <Icon name="warehouse" />
            <span />
            <span />
            <div>
              <i />
              <i />
              <i />
            </div>
          </div>
          <div className="hero-art-badge">
            <Icon name="calendar" />
          </div>
          <div className="hero-art-check">✓</div>
        </div>
      </section>
      <nav className="dashboard-shortcuts" aria-label="Szybki dostęp">
        <button onClick={() => navigate('Magazyn')}>
          <span className="shortcut-icon">
            <Icon name="warehouse" />
          </span>
          <span>
            <strong>Magazyn</strong>
            <small>Materiały i wyposażenie</small>
          </span>
          <b aria-hidden="true">↗</b>
        </button>
        <button onClick={() => navigate('Komunikacja')}>
          <span className="shortcut-icon">
            <Icon name="chat" />
          </span>
          <span>
            <strong>Komunikacja</strong>
            <small>Porozmawiaj z zespołem</small>
          </span>
          <b aria-hidden="true">↗</b>
        </button>
        <button onClick={() => window.dispatchEvent(new Event('open-own-profile'))}>
          <span className="shortcut-icon">
            <Icon name="user" />
          </span>
          <span>
            <strong>Mój profil</strong>
            <small>Twoje dane i ustawienia</small>
          </span>
          <b aria-hidden="true">↗</b>
        </button>
      </nav>
      <div className="dashboard-board-heading">
        <div>
          <span className="section-kicker">NA BIEŻĄCO</span>
          <h2>Twoja przestrzeń</h2>
        </div>
        <span className="live-indicator">
          <i />
          Automatyczne odświeżanie
        </span>
      </div>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}{' '}
          <button className="secondary-button" onClick={() => setRevision((r) => r + 1)}>
            Ponów wczytywanie pulpitu
          </button>
        </p>
      )}
      {!layout && !error ? (
        <p role="status">Ładowanie pulpitu…</p>
      ) : (
        layout && (
          <>
            <div className="dashboard-grid">
              {layout.tiles
                .filter((t) => t.visible)
                .map((t) => (
                  <section
                    key={t.id}
                    className={
                      'widget dashboard-tile dashboard-tile-' +
                      t.id +
                      (t.width === 2 ? ' dashboard-wide' : '')
                    }
                    aria-label={displayText(labels[t.id])}
                  >
                    <header className="dashboard-tile-header">
                      <span className="tile-icon">
                        <Icon name={icons[t.id]} />
                      </span>
                      <div>
                        <span className="tile-caption">{descriptions[t.id]}</span>
                        <h2>{labels[t.id]}</h2>
                      </div>
                    </header>
                    <div className="dashboard-tile-content">
                      {t.id === 'notifications' ? (
                        <Notifications embedded />
                      ) : t.id === 'warehouse' ? (
                        <WarehouseTile />
                      ) : t.id === 'messages' ? (
                        <MessagesTile />
                      ) : (
                        <CalendarTile />
                      )}
                    </div>
                  </section>
                ))}
            </div>
            {!layout.tiles.some((t) => t.visible) && (
              <div className="dashboard-empty">
                <Icon name="grid" />
                <h3>Zrób miejsce na to, co ważne</h3>
                <p>Włącz wybrane kafelki w swoim profilu, w sekcji „Wygląd pulpitu”.</p>
                <button
                  className="primary-button"
                  onClick={() => window.dispatchEvent(new CustomEvent('open-profile-settings'))}
                >
                  Przejdź do ustawień pulpitu
                </button>
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}
