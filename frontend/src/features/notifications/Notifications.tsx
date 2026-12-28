import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState } from 'react';
import { api, mutate } from '@/lib/api';
import { Icon } from '@/components/ui/Icon';
interface Notice {
  targetKind?: string;
  targetDepartmentId?: number | null;
  targetAssignmentId?: number | null;
  id: number;
  body: string;
  createdAt: string;
  readAt: string | null;
  sender: string;
}
interface Inbox {
  unread: number;
  items: Notice[];
}
/**
 * Buduję widok powiadomień i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola bell, embedded.
 * @returns elementy React składające się na opisany widok
 */
export function Notifications({
  bell = false,
  embedded = false,
}: {
  bell?: boolean;
  embedded?: boolean;
}) {
  const [data, setData] = useState<Inbox>({ unread: 0, items: [] }),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);
  /**
   * Odświeżam dane powiadomień.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function refresh() {
    try {
      setData(await api<Inbox>('/notifications'));
      setError('');
    } catch {
      setError('Nie udało się pobrać powiadomień.');
    }
  }
  useEffect(() => {
    let active = true;
    /**
     * Wczytuję dane powiadomień.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończenia operacji
     */
    async function load() {
      if (!active) {
        return;
      }
      try {
        const d = await api<Inbox>('/notifications');
        if (active) {
          setData(d);
          setError('');
        }
      } catch {
        if (active) {
          setError('Nie udało się pobrać powiadomień.');
        }
      }
    }
    void load();
    const timer = window.setInterval(load, 10000);
    window.addEventListener('notifications-updated', load);
    /**
     * Zamykam rozwijany panel po kliknięciu poza jego obszarem.
     * @param e zdarzenie interfejsu
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const outside = (e: MouseEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target)) {
        root.current.open = false;
      }
    };
    document.addEventListener('mousedown', outside);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('notifications-updated', load);
      document.removeEventListener('mousedown', outside);
    };
  }, []);
  /**
   * Odczytuję dane powiadomień.
   * @param id identyfikator zasobu objętego operacją powiadomień
   * @param targetKind rodzaj celu powiadomienia decydujący o widoku docelowym
   * @param departmentId identyfikator działu
   * @param assignmentId identyfikator przypisania
   * @returns Promise zakończenia operacji
   */
  async function read(
    id?: number,
    targetKind = 'PROFILE_TOOLS',
    departmentId?: number | null,
    assignmentId?: number | null,
  ) {
    setBusy(true);
    try {
      await mutate(id ? '/notifications/' + id + '/read' : '/notifications/read-all');
      await refresh();
      window.dispatchEvent(new Event('notifications-updated'));
      if (id) {
        if (root.current) {
          root.current.open = false;
        }
        if (targetKind.startsWith('DEPARTMENT_ACCESS_') && departmentId && assignmentId) {
          window.dispatchEvent(
            new CustomEvent('open-department-member', {
              detail: { departmentId, assignmentId, requestKey: id },
            }),
          );
        } else if (targetKind === 'ORGANIZATION') {
          window.dispatchEvent(new CustomEvent('dashboard-navigate', { detail: 'Organizacja' }));
        } else {
          window.dispatchEvent(new Event('open-own-tools'));
        }
      }
    } catch {
      setError('Nie udało się oznaczyć powiadomienia. Spróbuj ponownie.');
    } finally {
      setBusy(false);
    }
  }
  const content = (
    <>
      <div className="section-heading">
        <h3>Powiadomienia</h3>
        <span>{data.unread} nieprzeczytanych</span>
      </div>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
          <button onClick={() => void refresh()}>Ponów</button>
        </p>
      )}
      {data.unread > 0 && (
        <button className="secondary-button" disabled={busy} onClick={() => void read()}>
          Oznacz wszystkie jako przeczytane
        </button>
      )}
      <div className="notification-list">
        {data.items.length === 0 ? (
          <p className="muted">Nie masz powiadomień.</p>
        ) : (
          data.items.map((n) => (
            <article
              key={n.id}
              className={n.readAt ? 'notification-item' : 'notification-item unread'}
            >
              <strong>{displayText(n.sender)}</strong>
              <time>
                {new Date(
                  /(?:Z|[+-]\d{2}:\d{2})$/.test(n.createdAt) ? n.createdAt : n.createdAt + 'Z',
                ).toLocaleString('pl-PL')}
              </time>
              <p>{displayText(n.body)}</p>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  void read(n.id, n.targetKind, n.targetDepartmentId, n.targetAssignmentId)
                }
              >
                {n.targetKind?.startsWith('DEPARTMENT_ACCESS_')
                  ? 'Otwórz osobę w Moim dziale'
                  : n.targetKind === 'ORGANIZATION'
                    ? 'Otwórz Organizację'
                    : 'Sprawdź mój profil'}
              </button>
              {!n.readAt && <small>Nieprzeczytane</small>}
            </article>
          ))
        )}
      </div>
      <small className="muted">Ostatnie 50 powiadomień</small>
    </>
  );
  return bell ? (
    <details
      className="notification-menu"
      ref={root}
      onToggle={() => {
        if (root.current?.open) {
          void refresh();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.currentTarget.open = false;
        }
      }}
    >
      <summary
        aria-label={displayText(
          data.unread
            ? 'Powiadomienia - masz nieprzeczytane'
            : 'Powiadomienia - brak nieprzeczytanych',
        )}
      >
        <Icon name="bell" />
        {data.unread > 0 && <span className="notification-dot" />}
      </summary>
      <div className="notification-dropdown">{displayText(content)}</div>
    </details>
  ) : embedded ? (
    <div className="notification-widget">{displayText(content)}</div>
  ) : (
    <article className="widget notification-widget">{displayText(content)}</article>
  );
}
