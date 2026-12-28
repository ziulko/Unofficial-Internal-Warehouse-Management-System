import { displayText } from '@/lib/displayText';
import { ProfileHeroArt } from '@/components/ui/ProfileHeroArt';
import {
  ConfigurationWarnings,
  type ConfigurationWarning,
} from '@/components/ui/ConfigurationWarnings';
import { PrivilegeCheckbox } from '@/components/ui/PrivilegeCheckbox';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
import { Icon } from '@/components/ui/Icon';

interface Department {
  id: number;
  name: string;
  canManagePositions: boolean;
  canCreateChat: boolean;
  canConfigurePool: boolean;
}
interface Position {
  id: number;
  departmentId: number;
  name: string;
  description: string | null;
  active: boolean;
  version: string;
  assignments: number;
  currentEmployees: number;
  acceptsNewAssignments: boolean;
  duties: string | null;
  allowedPermissions: string[];
  deniedPermissions: string[];
}
interface PermissionOption {
  code: string;
  label: string;
  canGrant: boolean;
  inPool: boolean;
}
interface Impact {
  version: string;
  token: string;
  employees: { employeeId: number; name: string; scheduled: boolean }[];
  permissions: string[];
}
type LifecycleAction = 'retire' | 'deactivate' | 'restore';
interface Member {
  employeeId: number;
  name: string;
  position: string | null;
  primary: boolean;
  assignmentId: number;
  positionId: number | null;
  accessApproved: boolean;
  accessSource: string;
  accessVersion: string;
  approvedBy: string | null;
  approvedAt: string | null;
}
interface Detail {
  warnings: ConfigurationWarning[];
  permissionOptions: PermissionOption[];
  department: Department;
  positions: Position[];
  members: Member[];
}
/**
 * Buduję widok działu i stanowisk i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola onOpenGroups, initialTarget.
 * @returns elementy React składające się na opisany widok
 */
export function MyDepartmentPage({
  onOpenGroups,
  initialTarget,
}: {
  onOpenGroups: (departmentId: number) => void;
  initialTarget?: { departmentId: number; assignmentId: number; requestKey: number };
}) {
  const highlighted = useRef<HTMLElement>(null);
  const [focusedAssignment, setFocusedAssignment] = useState<number>();
  const appliedTarget = useRef<string>(''),
    selectedTarget = useRef<number | undefined>(undefined);
  const reviewPanel = useRef<HTMLElement>(null),
    editPanel = useRef<HTMLFormElement>(null);
  const [section, setSection] = useState<'information' | 'positions' | 'permissions'>(
      'information',
    ),
    [memberSearch, setMemberSearch] = useState(''),
    [permissionPosition, setPermissionPosition] = useState(''),
    [revision, setRevision] = useState(0);
  const [review, setReview] = useState<{
    position: Position;
    action: LifecycleAction;
    impact: Impact;
  } | null>(null);
  useEffect(() => {
    if (review) {
      reviewPanel.current?.focus();
    }
  }, [review]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selected, setSelected] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editing, setEditing] = useState<Position | null>(null);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (creating || editing) {
      editPanel.current?.querySelector<HTMLInputElement>('input')?.focus();
    }
  }, [creating, editing]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    api<Department[]>('/departments/mine')
      .then((items) => {
        if (active) {
          setDepartments(items);
          setSelected((old) =>
            items.some((d) => String(d.id) === old) ? old : items[0] ? String(items[0].id) : '',
          );
          if (!items.length) {
            setLoading(false);
          }
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    if (!selected) {
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setDetail(null);
    setEditing(null);
    setCreating(false);
    setReview(null);
    setNotice('');
    api<Detail>(`/departments/${selected}`)
      .then((value) => {
        if (active) {
          setDetail(value);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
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
  }, [selected, revision]);
  useEffect(() => {
    if (
      !initialTarget ||
      !departments.length ||
      selectedTarget.current === initialTarget.requestKey
    ) {
      return;
    }
    if (!departments.some((d) => d.id === initialTarget.departmentId)) {
      setError('Nie masz już dostępu do działu wskazanego w powiadomieniu.');
      return;
    }
    selectedTarget.current = initialTarget.requestKey;
    setSelected(String(initialTarget.departmentId));
  }, [initialTarget, departments]);
  useEffect(() => {
    if (
      !initialTarget ||
      !detail ||
      detail.department.id !== initialTarget.departmentId ||
      selected !== String(initialTarget.departmentId)
    ) {
      return;
    }
    const key = initialTarget.requestKey + ':' + initialTarget.assignmentId;
    if (appliedTarget.current === key) {
      return;
    }
    appliedTarget.current = key;
    setSection('permissions');
    setFocusedAssignment(initialTarget.assignmentId);
    if (!detail.members.some((m) => m.assignmentId === initialTarget.assignmentId)) {
      setNotice('To przypisanie nie jest już aktualne. Lista pokazuje obecny zespół działu.');
    }
  }, [initialTarget, detail, selected]);
  useEffect(() => {
    if (section === 'permissions' && focusedAssignment) {
      highlighted.current?.focus();
    }
  }, [section, focusedAssignment, detail]);
  const filtered = (detail?.positions || []).filter((p) =>
    search
      .toLocaleLowerCase('pl')
      .trim()
      .split(/\s+/)
      .every((word) =>
        [p.name, p.description, p.duties]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('pl')
          .includes(word),
      ),
  );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 10) - 1));
  useEffect(() => {
    setPage(0);
    setSearch('');
    setMemberSearch('');
    setPermissionPosition('');
    setSection('information');
  }, [selected]);
  /**
   * Zapisuję zmiany działu i stanowisk.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail?.department.canManagePositions) {
      return;
    }
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    setNotice('');
    try {
      setDetail(
        await mutate<Detail>(
          `/departments/${selected}/positions${editing ? `/${editing.id}` : ''}`,
          {
            name: String(data.get('name')).trim(),
            description: String(data.get('description') || '').trim() || null,
            active: editing?.active ?? true,
            acceptsNewAssignments: editing?.acceptsNewAssignments ?? true,
            duties: String(data.get('duties') || '').trim() || null,
            allowedPermissions: detail!.permissionOptions
              .filter((p) => data.has('permission-' + p.code))
              .map((p) => p.code),
            deniedPermissions: detail!.permissionOptions
              .filter((p) => p.inPool && !data.has('permission-' + p.code))
              .map((p) => p.code),
            expectedVersion: editing?.version,
          },
        ),
      );
      setEditing(null);
      setCreating(false);
      setNotice('Zapisano stanowisko.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać stanowiska.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Przygotowuję podsumowanie zmiany przed zatwierdzeniem.
   * @param position dane stanowiska
   * @param action rodzaj akcji do wykonania
   * @returns Promise zakończenia operacji
   */
  async function reviewChange(position: Position, action: LifecycleAction) {
    if (!detail?.department.canManagePositions) {
      return;
    }
    setPending(true);
    setError('');
    setNotice('');
    setReview(null);
    try {
      const impact = await api<Impact>(`/departments/${selected}/positions/${position.id}/impact`);
      if (impact.version !== position.version) {
        setDetail(await api<Detail>(`/departments/${selected}`));
        throw new Error(
          'Stanowisko zostało zmienione. Sprawdź aktualne dane i wybierz zmianę statusu ponownie.',
        );
      }
      setReview({ position, action, impact });
      setEditing(null);
      setCreating(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się sprawdzić przypisań.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Stosuję zmianę stanu stanowiska i odświeżam dane działu.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function applyLifecycle() {
    if (!review || !detail?.department.canManagePositions) {
      return;
    }
    setPending(true);
    setError('');
    try {
      const { position, action, impact } = review;
      setDetail(
        await mutate<Detail>(`/departments/${selected}/positions/${position.id}`, {
          name: position.name,
          description: position.description,
          duties: position.duties,
          active: action !== 'deactivate',
          acceptsNewAssignments: action === 'restore',
          allowedPermissions: position.allowedPermissions,
          expectedVersion: impact.version,
          impactToken: impact.token,
        }),
      );
      setReview(null);
      setNotice(
        action === 'retire'
          ? 'Wycofano stanowisko z nowych przypisań. Dotychczasowe uprawnienia pozostają.'
          : action === 'deactivate'
            ? 'Dezaktywowano stanowisko. Jego nadania uprawnień przestały działać; przypisania i historia pozostają.'
            : 'Przywrócono stanowisko do nowych przypisań.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zmienić statusu.');
      setReview(null);
      try {
        setDetail(await api<Detail>(`/departments/${selected}`));
      } catch {
        /* Keep the original action error. */
      }
    } finally {
      setPending(false);
    }
  }
  /**
   * Usuwam wskazany wpis działu i stanowisk.
   * @param position dane stanowiska
   * @returns Promise zakończenia operacji
   */
  async function remove(position: Position) {
    if (!detail?.department.canManagePositions) {
      return;
    }
    setPending(true);
    setError('');
    try {
      setDetail(
        await mutate<Detail>(`/departments/${selected}/positions/${position.id}/delete`, {
          expectedVersion: position.version,
        }),
      );
      setNotice('Usunięto nieużywane stanowisko.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się usunąć stanowiska.');
    } finally {
      setPending(false);
    }
  }

  /**
   * Zapisuję decyzję o prawach stanowiska przypisanego pracownikowi.
   * @param member dane uczestnika lub przypisania
   * @param approved decyzja zatwierdzająca lub odrzucająca
   * @returns Promise zakończenia operacji
   */
  async function approveMember(member: Member, approved: boolean) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      setDetail(
        await mutate<Detail>(`/departments/${selected}/members/${member.assignmentId}/access`, {
          approved,
          expectedVersion: member.accessVersion,
        }),
      );
      setNotice(
        approved
          ? 'Zatwierdzono prawa stanowiska pracownika.'
          : 'Cofnięto zgodę na prawa stanowiska. Inne źródła dostępu są sprawdzane osobno.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać decyzji.');
      try {
        setDetail(await api<Detail>(`/departments/${selected}`));
      } catch {
        /* Preserve decision error. */
      }
    } finally {
      setPending(false);
    }
  }
  /**
   * Wczytuję wpis do edycji działu i stanowisk.
   * @param position dane stanowiska
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function beginEdit(position?: Position) {
    if (!detail?.department.canManagePositions) {
      return;
    }
    setSection('positions');
    setEditing(position || null);
    setCreating(!position);
    setReview(null);
    setError('');
    setNotice('');
  }
  const people = detail ? [...new Set(detail.members.map((m) => m.employeeId))].length : 0;
  const activePositions = detail?.positions.filter((p) => p.active) || [];
  const members = (detail?.members || []).filter((m) =>
    memberSearch
      .toLocaleLowerCase('pl')
      .trim()
      .split(/\s+/)
      .every((w) =>
        (m.name + ' ' + m.employeeId + ' ' + (m.position || ''))
          .toLocaleLowerCase('pl')
          .includes(w),
      ),
  );
  const sections = [
    {
      id: 'information',
      title: 'Informacje o dziale',
      hint: 'Zespół i wspólna przestrzeń',
      icon: 'users',
    },
    { id: 'positions', title: 'Stanowiska', hint: 'Obowiązki i przypisania', icon: 'invoice' },
    { id: 'permissions', title: 'Uprawnienia', hint: 'Pula praw i zakres nadawania', icon: 'lock' },
  ] as const;
  return (
    <div className="department-page own-profile">
      <header className="department-page-heading">
        <div className="profile-page-heading">
          <span className="section-kicker">ZESPÓŁ I ORGANIZACJA</span>
          <h1>Mój dział</h1>
          <p>Ludzie, stanowiska i zasady wspólnej pracy.</p>
        </div>
        <div className="department-page-actions">
          {departments.length > 1 && (
            <label>
              Wybrany dział
              <select
                disabled={pending}
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {displayText(d.name)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="secondary-button"
            disabled={pending || loading}
            onClick={() => setRevision((r) => r + 1)}
          >
            <Icon name="refresh" />
            Odśwież dział
          </button>
        </div>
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
      {loading ? (
        <div className="department-loading" role="status">
          Ładowanie działu…
        </div>
      ) : !selected ? (
        <div className="department-empty">
          <Icon name="users" />
          <h2>Brak dostępnego działu</h2>
          <p>Sprawdź przypisanie do działu lub uprawnienia swojego konta.</p>
        </div>
      ) : detail ? (
        <>
          <section
            className="profile-hero profile-hero-illustrated department-hero"
            aria-label="Podsumowanie działu"
          >
            <ProfileHeroArt kind="team" />
            <div className="profile-identity">
              <div className="profile-large-avatar" aria-hidden="true">
                <Icon name="users" />
              </div>
              <div>
                <span className="profile-role-label">WSPÓLNA PRZESTRZEŃ ZESPOŁU</span>
                <h2>{displayText(detail.department.name)}</h2>
                <p>
                  Dział #{displayText(detail.department.id)} · Zespół, obowiązki i dostęp do
                  codziennych zadań
                </p>
              </div>
            </div>
            <dl className="profile-hero-facts">
              <div>
                <dt>
                  <Icon name="users" />
                  Pracownicy
                </dt>
                <dd>
                  Osoby: {people} · Przypisania: {detail.members.length}
                </dd>
              </div>
              <div>
                <dt>
                  <Icon name="invoice" />
                  Aktywne stanowiska
                </dt>
                <dd>
                  {activePositions.length}
                  <small>
                    W tym wycofane z nowych przypisań:{' '}
                    {activePositions.filter((p) => !p.acceptsNewAssignments).length}
                  </small>
                </dd>
              </div>
              <div>
                <dt>
                  <Icon name="lock" />
                  Twój dostęp
                </dt>
                <dd>
                  {displayText(
                    detail.department.canManagePositions
                      ? 'Zarządzanie stanowiskami'
                      : 'Podgląd informacji',
                  )}
                  <small>
                    {displayText(
                      detail.department.canManagePositions
                        ? 'Edycja praw w przyznanym zakresie'
                        : 'Edycja dostępna dla uprawnionych osób',
                    )}
                  </small>
                </dd>
              </div>
            </dl>
          </section>
          {detail.warnings.length > 0 && (
            <details className="department-warnings">
              <summary>
                <Icon name="alert" />
                <span>Konfiguracja działu wymaga uwagi</span>
                <b>{detail.warnings.length}</b>
              </summary>
              <ConfigurationWarnings warnings={detail.warnings} />
            </details>
          )}
          <div className="profile-workspace department-workspace">
            <aside className="profile-navigation">
              <p className="section-kicker">PRZESTRZEŃ DZIAŁU</p>
              <nav aria-label="Sekcje mojego działu">
                {sections.map((s) => (
                  <button
                    key={s.id}
                    disabled={pending}
                    className={section === s.id ? 'active' : ''}
                    aria-current={section === s.id ? 'page' : undefined}
                    onClick={() => setSection(s.id)}
                  >
                    <Icon name={s.icon} />
                    <span>
                      <strong>{displayText(s.title)}</strong>
                      <small>{s.hint}</small>
                    </span>
                    <span className="profile-nav-arrow" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
              </nav>
              <div className="profile-nav-note">
                <Icon name="lock" />
                <p>
                  {displayText(
                    detail.department.canManagePositions
                      ? 'Możesz zarządzać stanowiskami. Nowe prawa nadasz tylko z przyznanej Ci puli.'
                      : 'Masz dostęp do informacji o dziale. Zmiany stanowisk i praw wymagają osobnych uprawnień.',
                  )}
                </p>
              </div>
            </aside>
            <div className="department-section-stack">
              <section
                className="profile-content department-section"
                aria-label="Informacje o dziale"
                hidden={section !== 'information'}
              >
                <div className="profile-section-heading">
                  <span className="section-kicker">WSPÓŁPRACA</span>
                  <h2>Informacje o dziale</h2>
                  <p>Twój zespół i szybki dostęp do wspólnych przestrzeni.</p>
                </div>
                <div className="department-shortcuts">
                  <button onClick={() => onOpenGroups(Number(selected))}>
                    <span className="tile-icon">
                      <Icon name="users" />
                    </span>
                    <strong>Grupy i projekty</strong>
                    <small>Zespoły i liderzy</small>
                    <span aria-hidden="true">↗</span>
                  </button>
                  <button
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('dashboard-navigate', { detail: 'Kalendarz' }),
                      )
                    }
                  >
                    <span className="tile-icon">
                      <Icon name="calendar" />
                    </span>
                    <strong>Kalendarz</strong>
                    <small>Spotkania i terminy</small>
                    <span aria-hidden="true">↗</span>
                  </button>
                  <button
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('dashboard-navigate', { detail: 'Komunikacja' }),
                      )
                    }
                  >
                    <span className="tile-icon">
                      <Icon name="chat" />
                    </span>
                    <strong>Komunikacja</strong>
                    <small>Rozmowy z zespołem</small>
                    <span aria-hidden="true">↗</span>
                  </button>
                </div>
                <div className="department-roster-heading">
                  <div>
                    <span className="section-kicker">LUDZIE W DZIALE</span>
                    <h3>
                      Zespół <span>{people}</span>
                    </h3>
                  </div>
                  {detail.members.length > 10 && (
                    <label className="department-search">
                      <span className="sr-only">Szukaj w zespole</span>
                      <Icon name="search" />
                      <input
                        type="search"
                        value={memberSearch}
                        maxLength={200}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="Osoba lub stanowisko…"
                      />
                    </label>
                  )}
                </div>
                {!members.length ? (
                  <p className="department-inline-empty">
                    {memberSearch
                      ? 'Brak osób pasujących do wyszukiwania.'
                      : 'Brak aktualnie przypisanych pracowników.'}
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table className="department-roster">
                      <thead>
                        <tr>
                          <th>Pracownik</th>
                          <th>Stanowisko</th>
                          <th>Przypisanie</th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m, i) => (
                          <tr key={m.employeeId + ':' + i}>
                            <td>
                              <div className="department-person">
                                <span aria-hidden="true">
                                  {displayText(
                                    m.name
                                      .split(/\s+/)
                                      .slice(0, 2)
                                      .map((n) => n[0])
                                      .join(''),
                                  )}
                                </span>
                                <div>
                                  <strong>{displayText(m.name)}</strong>
                                  <small>ID {m.employeeId}</small>
                                </div>
                              </div>
                            </td>
                            <td>
                              {m.position || 'Nieokreślone'}
                              {m.position && !m.accessApproved && (
                                <small className="attention-text">
                                  Oczekuje na zatwierdzenie praw
                                </small>
                              )}
                            </td>
                            <td>
                              <span
                                className={'department-membership' + (m.primary ? ' primary' : '')}
                              >
                                {m.primary ? 'Główny dział' : 'Dodatkowe przypisanie'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="department-info-note">
                  <Icon name="users" />
                  <p>
                    Grupy tworzą uprawnieni szefowie działów i osoby zarządzające. Lider może
                    zmieniać skład swojej grupy. Szczegóły znajdziesz w „Grupy i projekty”.
                  </p>
                </div>
              </section>
              <section
                className="profile-content department-section"
                aria-label="Stanowiska"
                hidden={section !== 'positions'}
              >
                <div className="department-content-heading">
                  <div className="profile-section-heading">
                    <span className="section-kicker">OBOWIĄZKI I PRZYPISANIA</span>
                    <h2>Stanowiska</h2>
                    <p>Wspólny słownik stanowisk w dziale {displayText(detail.department.name)}.</p>
                  </div>
                  {detail.department.canManagePositions && (
                    <button
                      className="primary-button"
                      disabled={pending || creating}
                      onClick={() => beginEdit()}
                    >
                      + Dodaj stanowisko
                    </button>
                  )}
                </div>
                <div className="department-position-summary">
                  <span>
                    <i className="position-state-dot active" />
                    Do nowych przypisań:{' '}
                    {detail.positions.filter((p) => p.active && p.acceptsNewAssignments).length}
                  </span>
                  <span>
                    <i className="position-state-dot retired" />
                    Wycofane:{' '}
                    {detail.positions.filter((p) => p.active && !p.acceptsNewAssignments).length}
                  </span>
                  {detail.department.canManagePositions && (
                    <span>
                      <i className="position-state-dot inactive" />
                      Dezaktywowane: {detail.positions.filter((p) => !p.active).length}
                    </span>
                  )}
                </div>
                {detail.department.canManagePositions && review && (
                  <section
                    ref={reviewPanel}
                    tabIndex={-1}
                    className="warning-banner lifecycle-review"
                    aria-label="Potwierdzenie zmiany statusu stanowiska"
                  >
                    <h3>
                      {review.action === 'deactivate'
                        ? 'Dezaktywacja stanowiska'
                        : review.action === 'retire'
                          ? 'Wycofanie z nowych przypisań'
                          : 'Przywrócenie stanowiska'}
                      : {displayText(review.position.name)}
                    </h3>
                    <p>
                      {review.action === 'deactivate'
                        ? 'Nadania uprawnień z tego stanowiska przestaną działać. Zakazy, przypisania i historia zostaną zachowane.'
                        : review.action === 'retire'
                          ? 'Obecne i zaplanowane przypisania zachowają uprawnienia. Stanowiska nie będzie można wybrać przy nowym przypisaniu.'
                          : 'Stanowisko będzie aktywne i dostępne do nowych przypisań. Jego uprawnienia znów będą obowiązywać.'}
                    </p>
                    <p>
                      Aktualne i zaplanowane przypisania - liczba osób:{' '}
                      <strong>{review.impact.employees.length}</strong>.
                    </p>
                    {review.impact.employees.length > 0 && (
                      <ul className="impact-employees">
                        {review.impact.employees.map((e) => (
                          <li key={e.employeeId}>
                            {displayText(e.name)} · ID {e.employeeId}
                            {e.scheduled ? ' · zaplanowane przypisanie' : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p>
                      Przywileje stanowiska:{' '}
                      {displayText(
                        review.impact.permissions
                          .map(
                            (code) =>
                              detail.permissionOptions.find((p) => p.code === code)?.label || code,
                          )
                          .join(', ') || 'Brak nadanych przywilejów',
                      )}
                      . Inne źródła dostępu są sprawdzane osobno.
                    </p>
                    <div className="actions">
                      <button
                        className="secondary-button"
                        disabled={pending}
                        onClick={() => setReview(null)}
                      >
                        Anuluj zmianę statusu
                      </button>
                      <button
                        className="primary-button"
                        disabled={pending}
                        onClick={applyLifecycle}
                      >
                        Potwierdź zmianę statusu
                      </button>
                    </div>
                  </section>
                )}
                {detail.department.canManagePositions && (creating || editing) && (
                  <form
                    ref={editPanel}
                    key={editing?.id || 'new'}
                    className="position-form department-position-form"
                    onSubmit={save}
                  >
                    <div className="department-form-heading">
                      <span className="section-kicker">STANOWISKO I ZAKRES DOSTĘPU</span>
                      <h3>{editing ? 'Edytuj stanowisko' : 'Nowe stanowisko'}</h3>
                      <p>Zapis obejmuje opis, obowiązki i zaznaczone prawa w tym dziale.</p>
                    </div>
                    <fieldset disabled={pending}>
                      <div className="form-grid">
                        <label>
                          Nazwa stanowiska *
                          <input
                            name="name"
                            required
                            maxLength={160}
                            defaultValue={editing?.name || ''}
                          />
                        </label>
                        <label>
                          Opis
                          <input
                            name="description"
                            maxLength={1000}
                            defaultValue={editing?.description || ''}
                          />
                        </label>
                      </div>
                      <label>
                        Obowiązki
                        <textarea
                          name="duties"
                          maxLength={2000}
                          defaultValue={editing?.duties || ''}
                        />
                      </label>
                      <div className="privileges-heading">
                        <h3>Przywileje stanowiska</h3>
                        <span>Domyślnie: Nie</span>
                      </div>
                      {!detail.permissionOptions.some((o) => o.canGrant) && (
                        <div className="warning-banner">
                          <strong>Brak przywilejów dostępnych do nadania w tym dziale</strong>
                          <p>
                            Właściciel lub pełny administrator musi skonfigurować pulę w
                            „Administracja → Uprawnienia działów”. Samo utworzenie stanowiska nie
                            przyznaje praw.
                          </p>
                          {detail.department.canConfigurePool && (
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() =>
                                window.dispatchEvent(
                                  new CustomEvent('dashboard-navigate', {
                                    detail: 'Administracja',
                                  }),
                                )
                              }
                            >
                              Otwórz konfigurację uprawnień
                            </button>
                          )}
                        </div>
                      )}
                      <div className="privilege-grid">
                        {detail.permissionOptions.map((option) => (
                          <PrivilegeCheckbox
                            key={option.code}
                            name={'permission-' + option.code}
                            label={option.label}
                            hint={
                              !option.inPool
                                ? 'Nieprzyznane do puli działu'
                                : !option.canGrant
                                  ? 'Poza Twoim zakresem nadawania'
                                  : undefined
                            }
                            defaultChecked={
                              editing?.allowedPermissions.includes(option.code) ?? false
                            }
                            disabled={
                              !option.canGrant && !editing?.allowedPermissions.includes(option.code)
                            }
                          />
                        ))}
                      </div>
                      <p className="muted">
                        Wybierz potrzebne przywileje. „Nie” oznacza brak zgody. Zmiana obejmie osoby
                        aktualnie na tym stanowisku. Dostęp do czatów zależy od członkostwa.
                      </p>
                      <p className="muted">
                        Status:{' '}
                        {editing && !editing.active
                          ? 'Dezaktywowane'
                          : editing && !editing.acceptsNewAssignments
                            ? 'Wycofane z nowych przypisań'
                            : 'Aktywne'}
                        . Status zmienisz przyciskami na liście.
                      </p>
                    </fieldset>
                    <div className="actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setCreating(false);
                          setEditing(null);
                        }}
                        disabled={pending}
                      >
                        Anuluj
                      </button>
                      <button className="primary-button" disabled={pending}>
                        Zapisz stanowisko
                      </button>
                    </div>
                  </form>
                )}
                {detail.positions.length > 10 && (
                  <label className="department-search position-search">
                    <span className="sr-only">Szukaj stanowiska</span>
                    <Icon name="search" />
                    <input
                      type="search"
                      maxLength={200}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(0);
                      }}
                      placeholder="Nazwa, opis lub obowiązki…"
                    />
                  </label>
                )}
                {!filtered.length ? (
                  <p className="department-inline-empty">
                    {search
                      ? 'Brak stanowisk pasujących do wyszukiwania.'
                      : 'Nie dodano jeszcze stanowisk.'}
                  </p>
                ) : (
                  <div className="department-positions">
                    {filtered.slice(currentPage * 10, currentPage * 10 + 10).map((p) => (
                      <article key={p.id} className="department-position-card">
                        <header>
                          <span className="tile-icon">
                            <Icon name="invoice" />
                          </span>
                          <div>
                            <h3>{displayText(p.name)}</h3>
                            <span>
                              Stanowisko #{p.id} · Osoby: {p.currentEmployees}
                            </span>
                          </div>
                          <span
                            className={
                              'department-position-state ' +
                              (!p.active
                                ? 'inactive'
                                : !p.acceptsNewAssignments
                                  ? 'retired'
                                  : 'active')
                            }
                          >
                            {!p.active
                              ? 'Dezaktywowane'
                              : !p.acceptsNewAssignments
                                ? 'Wycofane z przypisań'
                                : 'Aktywne'}
                          </span>
                        </header>
                        {p.description && (
                          <p className="department-position-description">
                            {displayText(p.description)}
                          </p>
                        )}
                        {p.duties && (
                          <details className="department-duties">
                            <summary>Zakres obowiązków</summary>
                            <p>{displayText(p.duties)}</p>
                          </details>
                        )}
                        <details className="department-position-permissions">
                          <summary>
                            <Icon name="lock" />
                            Uprawnienia stanowiska{' '}
                            <span>
                              Nadane prawa:{' '}
                              {
                                p.allowedPermissions.filter(
                                  (code) => !p.deniedPermissions.includes(code),
                                ).length
                              }
                            </span>
                          </summary>
                          {detail.permissionOptions.filter(
                            (o) =>
                              p.allowedPermissions.includes(o.code) ||
                              p.deniedPermissions.includes(o.code),
                          ).length ? (
                            <ul>
                              {detail.permissionOptions
                                .filter(
                                  (o) =>
                                    p.allowedPermissions.includes(o.code) ||
                                    p.deniedPermissions.includes(o.code),
                                )
                                .map((o) => (
                                  <li key={o.code}>
                                    <span
                                      className={
                                        p.deniedPermissions.includes(o.code) ? 'denied' : 'allowed'
                                      }
                                    >
                                      {p.deniedPermissions.includes(o.code) ? 'Nie' : 'Tak'}
                                    </span>
                                    {displayText(o.label)}
                                  </li>
                                ))}
                            </ul>
                          ) : (
                            <p>Brak zapisanych uprawnień operacyjnych.</p>
                          )}
                          {!p.active && (
                            <p>Stanowisko jest dezaktywowane - jego nadania praw nie działają.</p>
                          )}
                        </details>
                        {detail.department.canManagePositions && (
                          <footer>
                            <button
                              className="secondary-button"
                              disabled={pending}
                              onClick={() => beginEdit(p)}
                            >
                              Edytuj stanowisko
                            </button>
                            <details className="department-position-actions">
                              <summary>Status i usuwanie</summary>
                              <div>
                                {p.active && p.acceptsNewAssignments && (
                                  <button
                                    className="secondary-button"
                                    disabled={pending}
                                    onClick={() => reviewChange(p, 'retire')}
                                  >
                                    Wycofaj z przypisań
                                  </button>
                                )}
                                {p.active && (
                                  <button
                                    className="secondary-button"
                                    disabled={pending}
                                    onClick={() => reviewChange(p, 'deactivate')}
                                  >
                                    Dezaktywuj
                                  </button>
                                )}
                                {(!p.active || !p.acceptsNewAssignments) && (
                                  <button
                                    className="secondary-button"
                                    disabled={pending}
                                    onClick={() => reviewChange(p, 'restore')}
                                  >
                                    Przywróć
                                  </button>
                                )}
                                <button
                                  className="secondary-button"
                                  disabled={pending || p.assignments > 0}
                                  title={displayText(
                                    p.assignments
                                      ? 'Stanowisko użyte w historii można dezaktywować.'
                                      : 'Usuń stanowisko, którego jeszcze nie użyto.',
                                  )}
                                  onClick={() => remove(p)}
                                >
                                  Usuń nieużywane
                                </button>
                              </div>
                              <p>
                                Stanowiska użyte w historii zachowujemy. Zmiana statusu wymaga
                                sprawdzenia wpływu na pracowników.
                              </p>
                            </details>
                          </footer>
                        )}
                      </article>
                    ))}
                  </div>
                )}
                {detail.positions.length > 10 && (
                  <div className="department-pagination">
                    <span>
                      Wyniki: {filtered.length} · strona {currentPage + 1} z{' '}
                      {Math.max(1, Math.ceil(filtered.length / 10))}
                    </span>
                    <div>
                      <button
                        className="secondary-button"
                        disabled={currentPage === 0}
                        onClick={() => setPage(currentPage - 1)}
                      >
                        Poprzednia
                      </button>
                      <button
                        className="secondary-button"
                        disabled={(currentPage + 1) * 10 >= filtered.length}
                        onClick={() => setPage(currentPage + 1)}
                      >
                        Następna
                      </button>
                    </div>
                  </div>
                )}
              </section>
              <section
                className="profile-content department-section"
                aria-label="Uprawnienia"
                hidden={section !== 'permissions'}
              >
                <div className="profile-section-heading">
                  <span className="section-kicker">ZASADY DOSTĘPU</span>
                  <h2>Uprawnienia</h2>
                  <p>
                    Pula praw operacyjnych zdefiniowana dla działu{' '}
                    {displayText(detail.department.name)}.
                  </p>
                </div>
                <div className="department-permissions-note">
                  <span className="tile-icon">
                    <Icon name="lock" />
                  </span>
                  <div>
                    <h3>
                      {displayText(
                        detail.department.canManagePositions
                          ? 'Nadajesz tylko przyznane prawa'
                          : 'Czytelny zakres praw działu',
                      )}
                    </h3>
                    <p>
                      {displayText(
                        detail.department.canManagePositions
                          ? 'Możliwość nadawania zależy od aktywności modułu, konfiguracji puli i Twojego dostępu. Zmiany zapisujesz przy konkretnym stanowisku.'
                          : 'To podgląd puli i ustawień stanowisk. Samo pokazanie prawa w tym miejscu nie oznacza dostępu do danej czynności.',
                      )}
                    </p>
                    <small>
                      Pula stanowisk nie obejmuje wynagrodzeń, haseł ani administracji. Dostęp do
                      czatów wynika z członkostwa.
                    </small>
                  </div>
                </div>
                {detail.department.canManagePositions && (
                  <div className="department-permission-editor">
                    <label>
                      Stanowisko do edycji
                      <select
                        value={permissionPosition}
                        disabled={pending}
                        onChange={(e) => setPermissionPosition(e.target.value)}
                      >
                        <option value="">Wybierz stanowisko</option>
                        {detail.positions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {displayText(p.name)}
                            {!p.active
                              ? ' · dezaktywowane'
                              : !p.acceptsNewAssignments
                                ? ' · wycofane'
                                : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="primary-button"
                      disabled={
                        pending ||
                        !detail.positions.some((p) => String(p.id) === permissionPosition)
                      }
                      onClick={() => {
                        const p = detail.positions.find((p) => String(p.id) === permissionPosition);
                        if (p) {
                          beginEdit(p);
                        }
                      }}
                    >
                      Edytuj prawa stanowiska
                    </button>
                  </div>
                )}
                <section className="department-access-review">
                  <h3>Zatwierdzanie praw pracowników</h3>
                  <p className="muted">
                    Przypisanie stanowiska przez kadry nie uruchamia jego przywilejów. Zgodę wydaje
                    szef działu, właściciel lub pełny administrator. Zmiana stanowiska albo działu
                    wymaga ponownego zatwierdzenia. Inne role i indywidualne zakazy są sprawdzane
                    oddzielnie.
                  </p>
                  <div className="department-access-list">
                    {detail.members.map((m) => {
                      const job = detail.positions.find((p) => p.id === m.positionId);
                      const eligible =
                        !!job?.active &&
                        job.allowedPermissions.every((code) =>
                          detail.permissionOptions.some(
                            (o) => o.code === code && o.inPool && o.canGrant,
                          ),
                        );
                      return (
                        <article
                          key={m.assignmentId}
                          ref={focusedAssignment === m.assignmentId ? highlighted : undefined}
                          tabIndex={focusedAssignment === m.assignmentId ? -1 : undefined}
                          className={
                            focusedAssignment === m.assignmentId
                              ? 'access-person-highlight'
                              : undefined
                          }
                          aria-label={displayText('Uprawnienia: ' + m.name)}
                        >
                          <div>
                            <strong>{displayText(m.name)}</strong>
                            <small>{m.position || 'Brak stanowiska'}</small>
                            <span
                              className={
                                m.accessApproved ? 'department-membership' : 'attention-text'
                              }
                            >
                              {m.accessApproved
                                ? 'Prawa stanowiska zatwierdzone'
                                : 'Prawa stanowiska oczekują na zgodę'}
                            </span>
                            <small>
                              {m.accessSource === 'LEGACY'
                                ? 'Dotychczasowy dostęp - zapis sprzed wprowadzenia zatwierdzeń'
                                : m.approvedBy
                                  ? m.approvedBy +
                                    (m.approvedAt
                                      ? ' · ' +
                                        new Date(
                                          /Z$/.test(m.approvedAt)
                                            ? m.approvedAt
                                            : m.approvedAt + 'Z',
                                        ).toLocaleString('pl-PL')
                                      : '')
                                  : ''}
                            </small>
                          </div>
                          {detail.department.canManagePositions && (
                            <button
                              className="secondary-button"
                              disabled={pending || (!m.accessApproved && !eligible)}
                              title={displayText(
                                !m.accessApproved && !eligible
                                  ? 'Wymagane aktywne stanowisko z prawami w Twojej puli nadawania.'
                                  : undefined,
                              )}
                              onClick={() => void approveMember(m, !m.accessApproved)}
                            >
                              {m.accessApproved ? 'Cofnij zgodę' : 'Zatwierdź prawa'}
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                  {!detail.members.length && <p>Brak aktualnych przypisań.</p>}
                </section>
                <div className="department-pool-heading">
                  <h3>
                    Pula działu{' '}
                    <span>{detail.permissionOptions.filter((o) => o.inPool).length}</span>
                  </h3>
                  <p>
                    Aktywne stanowiska obejmują również wycofane z nowych przypisań. Dezaktywowane
                    nie nadają praw.
                  </p>
                </div>
                {!detail.permissionOptions.some((o) => o.inPool) ? (
                  <p className="department-inline-empty">
                    Nie zdefiniowano praw operacyjnych w puli tego działu.
                  </p>
                ) : (
                  <div className="department-permission-list">
                    {detail.permissionOptions
                      .filter((o) => o.inPool)
                      .map((o) => {
                        const assigned = activePositions.filter(
                          (p) =>
                            p.allowedPermissions.includes(o.code) &&
                            !p.deniedPermissions.includes(o.code),
                        );
                        return (
                          <article key={o.code}>
                            <span className="department-permission-icon">
                              <Icon name="lock" />
                            </span>
                            <div>
                              <h4>{displayText(o.label)}</h4>
                              <small>{o.code}</small>
                              <p>Aktywne stanowiska z nadaniem: {assigned.length}</p>
                              {assigned.length > 0 && (
                                <details>
                                  <summary>Pokaż stanowiska</summary>
                                  <ul>
                                    {assigned.map((p) => (
                                      <li key={p.id}>
                                        {displayText(p.name)}
                                        {!p.acceptsNewAssignments
                                          ? ' · wycofane z nowych przypisań'
                                          : ''}
                                      </li>
                                    ))}
                                  </ul>
                                </details>
                              )}
                            </div>
                            <span
                              className={
                                'department-grant-status' +
                                (detail.department.canManagePositions && o.canGrant
                                  ? ' can-grant'
                                  : '')
                              }
                            >
                              {displayText(
                                detail.department.canManagePositions
                                  ? o.canGrant
                                    ? 'Możesz nadawać'
                                    : 'Poza zakresem nadawania'
                                  : 'W puli działu',
                              )}
                            </span>
                          </article>
                        );
                      })}
                  </div>
                )}
                <p className="department-permission-footnote">
                  Widok opisuje ustawienia stanowisk. Ostateczny dostęp pracownika uwzględnia także
                  inne role i indywidualne zakazy.
                </p>
              </section>
            </div>
          </div>
        </>
      ) : (
        <div className="department-empty">
          <p>Nie udało się wczytać działu.</p>
          <button className="secondary-button" onClick={() => setRevision((r) => r + 1)}>
            Spróbuj ponownie
          </button>
        </div>
      )}
    </div>
  );
}
