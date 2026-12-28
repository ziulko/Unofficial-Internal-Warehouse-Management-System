import { displayText } from '@/lib/displayText';
import { organizationLabels } from '@/features/organization/OrganizationPage';
import { BulkPositionTransfer } from './BulkPositionTransfer';
import { ConfigurationWarnings } from '@/components/ui/ConfigurationWarnings';
import { Icon } from '@/components/ui/Icon';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { SessionUser } from '@/features/identity/auth';
import { EmployeeForm } from './EmployeeForm';
import { positionWarningLabels, date, type EmployeePage, type Profile } from './employees';
import { EmployeeProfile } from './EmployeeProfile';
/**
 * Buduję widok pracowników i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola user.
 * @returns elementy React składające się na opisany widok
 */
export function EmployeesPage({ user }: { user: SessionUser }) {
  const [data, setData] = useState<EmployeePage | null>(null),
    [profile, setProfile] = useState<Profile | null>(null),
    [bulk, setBulk] = useState(false),
    [notice, setNotice] = useState(''),
    [creating, setCreating] = useState(false),
    [page, setPage] = useState(0),
    [attentionOnly, setAttentionOnly] = useState(false),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [profileLoading, setProfileLoading] = useState(false),
    [profileError, setProfileError] = useState(''),
    [targetId, setTargetId] = useState<number | null>(null);
  const request = useRef(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(0);
      setQuery(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<EmployeePage>(
      `/employees?page=${page}&q=${encodeURIComponent(query)}&attentionOnly=${attentionOnly}`,
    )
      .then((d) => {
        if (active) {
          setData(d);
          const last = Math.max(0, Math.ceil(d.total / d.pageSize) - 1);
          if (page > last) {
            setPage(last);
          }
        }
      })
      .catch((e) => {
        if (active) {
          setData(null);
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
  }, [page, revision, query, attentionOnly]);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  /**
   * Otwieram szczegóły pracowników.
   * @param id identyfikator zasobu objętego operacją pracowników
   * @returns Promise zakończenia operacji
   */
  async function open(id: number) {
    const token = ++request.current;
    setTargetId(id);
    setProfileLoading(true);
    setProfileError('');
    setProfile(null);
    setNotice('');
    try {
      const p = await api<Profile>('/employees/' + id);
      if (token === request.current) {
        setProfile(p);
      }
    } catch (e) {
      if (token === request.current) {
        setProfileError(e instanceof Error ? e.message : 'Nie udało się pobrać profilu.');
      }
    } finally {
      if (token === request.current) {
        setProfileLoading(false);
      }
    }
  }
  /**
   * Wracam do listy i zamykam szczegóły wybranego wpisu.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function back() {
    request.current++;
    setProfile(null);
    setTargetId(null);
    setProfileError('');
    setProfileLoading(false);
    setCreating(false);
    setError('');
    setRevision((r) => r + 1);
  }
  /**
   * Odświeżam dane interfejsu po zapisaniu zmiany.
   * @param p dane operacji opisane przez typ Profile
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function updated(p: Profile) {
    setProfile(p);
    setData((old) =>
      old
        ? { ...old, items: old.items.map((e) => (e.id === p.employee.id ? p.employee : e)) }
        : old,
    );
  }
  if (bulk) {
    return (
      <div className="employees-page">
        <div className="profile-page-heading">
          <span className="section-kicker">PRZYPISANIA WYMAGAJĄCE UWAGI</span>
          <h1>Przeniesienie pracowników</h1>
        </div>
        <BulkPositionTransfer
          onCancel={() => {
            setBulk(false);
            setRevision((r) => r + 1);
          }}
          onSaved={(message) => {
            setNotice(message);
            setBulk(false);
            setPage(0);
            setRevision((r) => r + 1);
          }}
        />
      </div>
    );
  }
  if (profile) {
    return (
      <EmployeeProfile
        key={profile.employee.id}
        profile={profile}
        user={user}
        onUpdated={updated}
        onBack={back}
      />
    );
  }
  if (targetId !== null) {
    return (
      <div className="employees-page">
        <button className="employee-back" onClick={back}>
          <Icon name="arrow-left" />
          Lista pracowników
        </button>
        <div className="profile-page-heading">
          <span className="section-kicker">KARTA PRACOWNIKA</span>
          <h1>Profil pracownika</h1>
        </div>
        {profileLoading ? (
          <div className="employee-loading" role="status">
            Ładowanie profilu…
          </div>
        ) : (
          <p className="form-error" role="alert">
            {profileError}
            <button className="secondary-button" onClick={() => void open(targetId)}>
              Spróbuj ponownie
            </button>
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="employees-page">
      <header className="employees-page-heading">
        <div className="profile-page-heading">
          <span className="section-kicker">ZESPÓŁ I ZATRUDNIENIE</span>
          <h1>{creating ? 'Nowy pracownik' : 'Pracownicy'}</h1>
          <p>
            {creating
              ? 'Dane, zatrudnienie i dostęp do aplikacji.'
              : 'Ludzie, którzy tworzą firmę. Dane i przypisania w jednym miejscu.'}
          </p>
        </div>
        {creating ? (
          <button className="secondary-button" onClick={back}>
            <Icon name="arrow-left" />
            Lista pracowników
          </button>
        ) : (
          user.canCreateEmployees && (
            <button
              className="primary-button employees-add"
              onClick={() => {
                setCreating(true);
                setNotice('');
              }}
            >
              <span aria-hidden="true">＋</span>Dodaj pracownika
            </button>
          )
        )}
      </header>
      {notice && (
        <p className="form-success" role="status">
          {displayText(notice)}
        </p>
      )}
      {creating ? (
        <div className="employee-create">
          <EmployeeForm
            canCreateAccounts={user.canCreateAccounts}
            canManageAccess={user.canManageAccess}
            canManageCompensation={user.canManageCompensation}
            onCancel={back}
            onSaved={(p) => {
              setProfile(p);
              setCreating(false);
              setRevision((r) => r + 1);
            }}
          />
        </div>
      ) : (
        <>
          {data && (
            <div className="employees-overview">
              <div className="employees-overview-card">
                <span className="tile-icon">
                  <Icon name="users" />
                </span>
                <div>
                  <strong>{data.total}</strong>
                  <span>
                    {query || attentionOnly
                      ? 'Pasujących kart pracowników'
                      : 'Kart pracowników w firmie'}
                  </span>
                </div>
              </div>
              <div
                className={
                  'employees-overview-card' + (data.attention.total ? ' has-attention' : '')
                }
              >
                <span className="tile-icon">
                  <Icon name="alert" />
                </span>
                <div>
                  <strong>{data.attention.total}</strong>
                  <span>Osób wymagających uwagi w firmie</span>
                </div>
              </div>
              <div className="employees-overview-card access-card">
                <span className="tile-icon">
                  <Icon name={user.canManageEmployees ? 'settings' : 'lock'} />
                </span>
                <div>
                  <strong>{user.canManageEmployees ? 'Odczyt i edycja' : 'Tylko odczyt'}</strong>
                  <span>
                    {user.canReadCompensation
                      ? 'Wynagrodzenia dostępne zgodnie z uprawnieniami'
                      : 'Wynagrodzenia chronione'}
                  </span>
                </div>
              </div>
            </div>
          )}
          {data && data.attention.total > 0 && (
            <section className="employees-attention" aria-label="Pracownicy wymagający uwagi">
              <Icon name="alert" />
              <div>
                <strong>Sprawdź przypisania stanowisk</strong>
                <p>
                  Liczba osób wymagających uwagi w całej firmie: {data.attention.total}. Otwórz
                  profil, aby sprawdzić szczegóły.
                </p>
                <details>
                  <summary>Przyczyny oznaczeń</summary>
                  <p>
                    Bez stanowiska: {data.attention.missingPosition} · Stanowisko dezaktywowane:{' '}
                    {data.attention.inactivePosition} · Wycofane z nowych przypisań:{' '}
                    {data.attention.retiredPosition} · Nieaktywny dział:{' '}
                    {data.attention.inactiveDepartment} · Oczekujące prawa:{' '}
                    {data.attention.pendingAccess}. Jedna osoba może mieć kilka oznaczeń.
                  </p>
                </details>
              </div>
              {user.canManageEmployees && data.attention.inactivePosition > 0 && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    setNotice('');
                    setBulk(true);
                  }}
                >
                  Przenieś pracowników
                </button>
              )}
            </section>
          )}
          {data && data.configurationWarnings.length > 0 && (
            <details className="employees-configuration">
              <summary>
                <Icon name="settings" />
                Konfiguracja działów <span>Ostrzeżenia: {data.configurationWarnings.length}</span>
              </summary>
              <ConfigurationWarnings warnings={data.configurationWarnings} />
            </details>
          )}
          <section className="employees-directory" aria-label="Lista pracowników">
            <div className="employees-directory-heading">
              <div>
                <span className="section-kicker">KATALOG ZESPOŁU</span>
                <h2>{attentionOnly ? 'Wymagający uwagi' : 'Wszyscy pracownicy'}</h2>
              </div>
              <span>{data ? data.pageSize : 10} osób na stronę</span>
            </div>
            <div className="employees-filters">
              <label className="employee-search">
                <span className="sr-only">Szukaj pracownika</span>
                <Icon name="search" />
                <input
                  type="search"
                  value={search}
                  maxLength={300}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Imię, nazwisko, ID, e-mail lub dział…"
                />
              </label>
              <label className="employees-attention-filter">
                <input
                  type="checkbox"
                  checked={attentionOnly}
                  onChange={(e) => {
                    setAttentionOnly(e.target.checked);
                    setPage(0);
                  }}
                />
                Tylko wymagający uwagi
              </label>
              {(search || attentionOnly) && (
                <button
                  className="employee-clear"
                  onClick={() => {
                    setSearch('');
                    setQuery('');
                    setAttentionOnly(false);
                    setPage(0);
                  }}
                >
                  Wyczyść filtry
                </button>
              )}
            </div>
            <p className="employee-search-help">
              Łącz słowa spacją, np. „Anna magazyn”. Każde słowo musi pasować do danych osoby.
            </p>
            {error && (
              <p className="form-error" role="alert">
                {displayText(error)}{' '}
                <button className="secondary-button" onClick={() => setRevision((r) => r + 1)}>
                  Spróbuj ponownie
                </button>
              </p>
            )}
            {loading ? (
              <div className="employee-loading" role="status">
                Ładowanie pracowników…
              </div>
            ) : (
              data && (
                <>
                  {!data.items.length ? (
                    <div className="employees-empty">
                      <Icon name="search" />
                      <h3>Nie znaleziono pracowników</h3>
                      <p>
                        {query || attentionOnly
                          ? 'Zmień kryteria lub wyczyść filtry, aby zobaczyć pozostałe osoby.'
                          : 'Lista jest jeszcze pusta.'}
                      </p>
                    </div>
                  ) : (
                    <div className="table-scroll">
                      <table className="employees-table">
                        <thead>
                          <tr>
                            <th>Pracownik</th>
                            <th>Dział i kontakt</th>
                            <th>Pierwsze zatrudnienie</th>
                            <th>
                              <span className="sr-only">Profil</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.items.map((e) => (
                            <tr key={e.id}>
                              <td>
                                <div className="employee-row-person">
                                  <span className="employee-list-avatar" aria-hidden="true">
                                    {displayText((e.firstName[0] + e.lastName[0]).toUpperCase())}
                                  </span>
                                  <div>
                                    <strong className="employee-name">
                                      {e.positionWarnings.length > 0 && (
                                        <span
                                          className="attention-dot"
                                          role="img"
                                          aria-label="Przypisanie stanowiska wymaga uwagi"
                                        />
                                      )}
                                      {displayText(e.firstName)} {displayText(e.lastName)}
                                    </strong>
                                    <span className="employee-row-role">
                                      {organizationLabels[e.organizationLevel] || 'Pracownik'}
                                    </span>
                                    <small>
                                      {e.employeeNumber} · ID {e.id}
                                    </small>
                                    {e.leadingGroups && (
                                      <small className="group-leader-tag">
                                        Lider grup: {e.leadingGroups}
                                      </small>
                                    )}
                                    {e.positionWarnings.length > 0 && (
                                      <details className="employee-row-warning">
                                        <summary>Wymaga uwagi</summary>
                                        <ul>
                                          {e.positionWarnings.map((code) => (
                                            <li key={code}>
                                              {positionWarningLabels[code] || code}
                                            </li>
                                          ))}
                                        </ul>
                                      </details>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span className="employee-department">
                                  {displayText(e.departments || 'Brak aktualnego działu')}
                                </span>
                                <span className="employee-row-email">
                                  {e.email || 'E-mail nieuzupełniony'}
                                </span>
                              </td>
                              <td>
                                <span className="employee-row-date">{date(e.hiredOn)}</span>
                              </td>
                              <td>
                                <button
                                  className="secondary-button employee-open"
                                  aria-label={displayText(
                                    'Profil: ' + e.firstName + ' ' + e.lastName,
                                  )}
                                  onClick={() => void open(e.id)}
                                >
                                  Otwórz profil <span aria-hidden="true">↗</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="employee-list-footer">
                    <span>
                      {data.total
                        ? `${page * data.pageSize + 1}-${Math.min((page + 1) * data.pageSize, data.total)} z ${data.total} wyników`
                        : '0 wyników'}
                    </span>
                    <div className="employee-list-pagination">
                      <button
                        className="secondary-button"
                        disabled={page === 0}
                        onClick={() => setPage((p) => p - 1)}
                        aria-label="Poprzednia strona pracowników"
                      >
                        <Icon name="arrow-left" />
                      </button>
                      <span>
                        Strona {page + 1} z {Math.max(1, Math.ceil(data.total / data.pageSize))}
                      </span>
                      <button
                        className="secondary-button"
                        disabled={(page + 1) * data.pageSize >= data.total}
                        onClick={() => setPage((p) => p + 1)}
                        aria-label="Następna strona pracowników"
                      >
                        <Icon name="arrow-right" />
                      </button>
                    </div>
                  </div>
                </>
              )
            )}
          </section>
        </>
      )}
    </div>
  );
}
