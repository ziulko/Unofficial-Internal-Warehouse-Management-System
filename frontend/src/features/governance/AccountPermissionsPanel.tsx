import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
import { Icon } from '@/components/ui/Icon';
interface Administrator {
  id: number;
  username: string;
  displayName: string;
  enabled: boolean;
  version: number;
  canCreateEmployees: boolean;
  canEditEmployees: boolean;
  canManageCompensation: boolean;
  canResetPasswords: boolean;
  canReadEmployees: boolean;
  canReadCompensation: boolean;
  canCreateAccounts: boolean;
  canReadBackups: boolean;
  canCreateBackups: boolean;
  canRestoreBackups: boolean;
  canConfigureBackups: boolean;
  canAccessMaintenance: boolean;
}
const primary = [
  {
    key: 'canCreateEmployees',
    label: 'Dodawanie pracowników',
    hint: 'Tworzenie nowych kart pracowników, niezależnie od edycji istniejących danych.',
    icon: 'users',
  },
  {
    key: 'canEditEmployees',
    label: 'Edycja danych pracowników',
    hint: 'Dane osobowe, umowy, okresy zatrudnienia, działy i stanowiska.',
    icon: 'invoice',
  },
  {
    key: 'canManageCompensation',
    label: 'Zmiana wynagrodzeń',
    hint: 'Zmiana stawek, również przy wyłączonej edycji pozostałych danych.',
    icon: 'settings',
  },
  {
    key: 'canResetPasswords',
    label: 'Resetowanie haseł',
    hint: 'Reset cudzych haseł z zachowaniem ochrony konta właściciela.',
    icon: 'lock',
  },
] as const;
const additional = [
  {
    key: 'canReadBackups',
    label: 'Podgląd kopii',
    hint: 'Lista archiwów, autorzy, walidacja i historia operacji.',
    icon: 'invoice',
  },
  {
    key: 'canCreateBackups',
    label: 'Tworzenie i walidacja kopii',
    hint: 'Wymaga także podglądu kopii. Operacje mogą powodować przerwę techniczną.',
    icon: 'settings',
  },
  {
    key: 'canRestoreBackups',
    label: 'Odtwarzanie danych',
    hint: 'Wymaga podglądu kopii. Pozwala cofnąć dane całej aplikacji.',
    icon: 'lock',
  },
  {
    key: 'canConfigureBackups',
    label: 'Harmonogram kopii',
    hint: 'Godzina, retencja i odroczenie najbliższej kopii o 24 godziny.',
    icon: 'calendar',
  },
  {
    key: 'canAccessMaintenance',
    label: 'Dostęp podczas przerwy',
    hint: 'Logowanie techniczne dopiero po zakończeniu operacji kopii.',
    icon: 'lock',
  },
  {
    key: 'canReadEmployees',
    label: 'Podgląd pracowników',
    hint: 'Wymagany do dodawania i obsługi cudzych kart pracowników.',
    icon: 'users',
  },
  {
    key: 'canReadCompensation',
    label: 'Podgląd wynagrodzeń',
    hint: 'Odczyt cudzych stawek. Własne wynagrodzenie pozostaje dostępne.',
    icon: 'invoice',
  },
  {
    key: 'canCreateAccounts',
    label: 'Tworzenie kont logowania',
    hint: 'Osobna zgoda na utworzenie loginu i hasła początkowego.',
    icon: 'user',
  },
] as const;
/**
 * Buduję widok uprawnień administratorów i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function AccountPermissionsPanel() {
  const [items, setItems] = useState<Administrator[]>([]),
    [selected, setSelected] = useState<number>(),
    [search, setSearch] = useState(''),
    [loading, setLoading] = useState(true),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const current = items.find((a) => a.id === selected);
  /**
   * Wczytuję dane uprawnień administratorów.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function load() {
    setLoading(true);
    try {
      const rows = await api<Administrator[]>('/administration/account-permissions');
      setItems(rows);
      setSelected((old) => (rows.some((r) => r.id === old) ? old : rows[0]?.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się pobrać kont.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  /**
   * Zapisuję zmiany uprawnień administratorów.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!current) {
      return;
    }
    const data = new FormData(e.currentTarget);
    setPending(true);
    setError('');
    setNotice('');
    try {
      const body = {
        expectedVersion: current.version,
        ...Object.fromEntries([...primary, ...additional].map((c) => [c.key, data.has(c.key)])),
      };
      const updated = await mutate<Administrator>(
        '/administration/account-permissions/' + current.id,
        body,
      );
      setItems((old) => old.map((a) => (a.id === updated.id ? updated : a)));
      setNotice(
        'Zapisałem uprawnienia. Administrator musi zalogować się ponownie. Zmiana jest widoczna w historii konta.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać uprawnień.');
      await load();
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel owner-account-permissions">
      <header className="profile-section-heading">
        <span className="section-kicker">DOSTĘP TECHNICZNY</span>
        <h2>Uprawnienia kont administratorów</h2>
        <p>
          Jako właściciel osobno decyduję o dostępie każdego administratora. Uprawnienia kont są
          niezależne od puli stanowisk działu.
        </p>
      </header>
      {error && (
        <p className="form-error" role="alert">
          {displayText(error)}
        </p>
      )}
      {notice && (
        <p className="form-success" role="status">
          {displayText(notice)}
        </p>
      )}
      <div className="owner-account-layout">
        <aside className="owner-account-list">
          <label>
            Szukaj administratora
            <input
              type="search"
              value={search}
              disabled={pending}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Imię lub login"
              maxLength={100}
            />
          </label>
          {loading ? (
            <p role="status">Ładowanie kont...</p>
          ) : (
            items
              .filter((a) =>
                (a.displayName + ' ' + a.username)
                  .toLocaleLowerCase('pl')
                  .includes(search.toLocaleLowerCase('pl')),
              )
              .map((a) => (
                <button
                  key={a.id}
                  className={a.id === selected ? 'selected' : ''}
                  aria-pressed={a.id === selected}
                  disabled={pending}
                  onClick={() => {
                    setSelected(a.id);
                    setError('');
                    setNotice('');
                  }}
                >
                  <span className="user-avatar">
                    <Icon name="user" />
                  </span>
                  <span>
                    <strong>{displayText(a.displayName)}</strong>
                    <small>
                      {a.username}
                      {!a.enabled ? ' (konto wyłączone)' : ''}
                    </small>
                  </span>
                </button>
              ))
          )}
        </aside>
        <div>
          {current ? (
            <form key={current.id + ':' + current.version} onSubmit={save}>
              <div className="section-heading">
                <div>
                  <h3>{displayText(current.displayName)}</h3>
                  <p className="muted">{current.username}</p>
                </div>
                <span className="badge">Administrator</span>
              </div>
              {!current.enabled && (
                <p className="warning-banner">
                  Konto jest wyłączone. Nie zmieniam jego dostępu w tym panelu.
                </p>
              )}
              <fieldset disabled={pending || !current.enabled}>
                <legend>Główne uprawnienia</legend>
                <div className="account-capability-grid">
                  {primary.map((c) => (
                    <label key={c.key} className="account-capability">
                      <span className="tile-icon">
                        <Icon name={c.icon} />
                      </span>
                      <span>
                        <strong>{displayText(c.label)}</strong>
                        <small>{c.hint}</small>
                      </span>
                      <input type="checkbox" name={c.key} defaultChecked={current[c.key]} />
                    </label>
                  ))}
                </div>
                <details className="account-extra-permissions">
                  <summary>Dane, konta i operacje techniczne</summary>
                  <div className="account-capability-grid">
                    {additional.map((c) => (
                      <label key={c.key} className="account-capability">
                        <span className="tile-icon">
                          <Icon name={c.icon} />
                        </span>
                        <span>
                          <strong>{displayText(c.label)}</strong>
                          <small>{c.hint}</small>
                        </span>
                        <input type="checkbox" name={c.key} defaultChecked={current[c.key]} />
                      </label>
                    ))}
                  </div>
                </details>
                <p className="muted">
                  Zaznaczenie oznacza zgodę. Odznaczenie odbiera dostęp. Wyłączenie podglądu
                  pracowników blokuje obsługę cudzych profili. Ograniczenie dotychczasowych praw
                  może odebrać status pełnego administratora technicznego. Nie zmieniam tutaj
                  funkcji zarządu, właściciela ani praw stanowiska.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={pending}
                    onClick={() => {
                      setError('');
                      setNotice('');
                      void load();
                    }}
                  >
                    Odśwież ustawienia
                  </button>
                  <button className="primary-button" disabled={pending || !current.enabled}>
                    Zapisz uprawnienia konta
                  </button>
                </div>
              </fieldset>
            </form>
          ) : (
            !loading && <p>Nie znalazłem kont administratorów do konfiguracji.</p>
          )}
        </div>
      </div>
    </section>
  );
}
