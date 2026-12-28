import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
export const organizationLabels: Record<string, string> = {
  OWNER: 'Właściciel',
  BOARD_MEMBER: 'Członek zarządu',
  DEPARTMENT_HEAD: 'Szef działu',
  EMPLOYEE: 'Pracownik',
};
interface Person {
  id: number;
  name: string;
  userId: number | null;
}
interface Appointment {
  userId: number;
  employeeId: number | null;
  name: string;
  active: boolean;
  removalPending?: boolean;
}
interface Department {
  isMember: boolean;
  id: number;
  name: string;
  boardUserId: number | null;
  boardName: string | null;
  heads: Appointment[];
  canManageHeads: boolean;
  canManageGroups: boolean;
}
interface Group {
  id: number;
  departmentId: number;
  name: string;
  purpose: string | null;
  type: string;
  active: boolean;
  version: string;
  leaderEmployeeId: number;
  leader: string;
  leaderEligible: boolean;
  canEdit: boolean;
  canEditMembers: boolean;
  members: { id: number; name: string; eligible: boolean }[];
}
interface BoardRemoval {
  id: number;
  targetUserId: number;
  target: string;
  requester: string;
  reason: string;
  status: string;
  requestedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
}
interface Overview {
  revision: number;
  canManageBoard: boolean;
  canManageSupervision: boolean;
  canRequestBoardRemoval: boolean;
  boardRemovalRequests: BoardRemoval[];
  owner: { userId: number; name: string; onBoard: boolean } | null;
  board: Appointment[];
  departments: Department[];
  groups: Group[];
}
/**
 * Dobieram polską formę rzeczownika przez Intl.PluralRules i łączę ją z liczbą.
 * @param n liczba używana do obliczenia lub formatowania
 * @param one funkcja zwrotna wywoływana przy e
 * @param few forma rzeczownika dla polskiej kategorii few
 * @param many forma rzeczownika dla polskiej kategorii many
 * @returns liczba oraz forma one, few albo many przekazana przez wywołującego
 */
function countLabel(n: number, one: string, few: string, many: string) {
  const form = new Intl.PluralRules('pl').select(n);
  return `${n} ${form === 'one' ? one : form === 'few' ? few : many}`;
}
/**
 * Buduję widok organizacji firmy i grup i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola initialDepartmentId.
 * @returns elementy React składające się na opisany widok
 */
export function OrganizationPage({ initialDepartmentId }: { initialDepartmentId?: number }) {
  const groupsPanel = useRef<HTMLElement>(null);
  const [removalTarget, setRemovalTarget] = useState<Appointment | null>(null),
    [reason, setReason] = useState(''),
    [ownerRemoval, setOwnerRemoval] = useState<Appointment | null>(null),
    [ownerDecision, setOwnerDecision] = useState<BoardRemoval | null>(null);
  const [data, setData] = useState<Overview | null>(null),
    [dept, setDept] = useState(''),
    [people, setPeople] = useState<Person[]>([]),
    [boardPeople, setBoardPeople] = useState<Person[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false),
    [editing, setEditing] = useState<Group | null>(null),
    [creating, setCreating] = useState(false),
    [memberSearch, setMemberSearch] = useState('');
  useEffect(() => {
    let active = true;
    api<Overview>('/organization')
      .then((d) => {
        if (active) {
          setData(d);
          setDept(
            String(
              (
                d.departments.find((x) => x.id === initialDepartmentId) ||
                d.departments.find((x) => x.canManageHeads || x.canManageGroups) ||
                d.departments.find((x) => x.isMember) ||
                d.departments[0]
              )?.id || '',
            ),
          );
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
  }, [initialDepartmentId]);
  const loaded = data !== null;
  useEffect(() => {
    if (initialDepartmentId && loaded) {
      groupsPanel.current?.focus();
    }
  }, [initialDepartmentId, loaded]);
  const selected = data?.departments.find((d) => d.id === Number(dept));
  const canRoster =
    !!selected &&
    (selected.canManageHeads ||
      selected.canManageGroups ||
      data!.groups.some((g) => g.departmentId === selected.id && g.canEditMembers));
  useEffect(() => {
    let active = true;
    setPeople([]);
    if (dept && canRoster) {
      api<Person[]>('/organization/people?departmentId=' + dept)
        .then((p) => {
          if (active) {
            setPeople(p);
          }
        })
        .catch((e) => {
          if (active) {
            setError(e.message);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [dept, canRoster]);
  useEffect(() => {
    let active = true;
    if (data?.canManageBoard) {
      api<Person[]>('/organization/people')
        .then((p) => {
          if (active) {
            setBoardPeople(p);
          }
        })
        .catch((e) => {
          if (active) {
            setError(e.message);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [data?.canManageBoard]);
  /**
   * Obsługuję wybraną akcję dla organizacji firmy i grup.
   * @param path ścieżka pliku lub adres zasobu
   * @param body dane operacji opisane przez typ unknown
   * @returns Promise zakończenia operacji
   */
  async function action(path: string, body: unknown) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutate('/organization/' + path, body);
      setData(await api<Overview>('/organization'));
      setEditing(null);
      setCreating(false);
      setRemovalTarget(null);
      setOwnerRemoval(null);
      setOwnerDecision(null);
      setReason('');
      setNotice(
        path === 'board-removals'
          ? 'Wniosek przekazano właścicielowi. Do zatwierdzenia funkcja członka zarządu pozostaje bez zmian.'
          : 'Zapisano decyzję. Uprawnienia techniczne kont pozostają zarządzane oddzielnie.',
      );
      window.dispatchEvent(new Event('organization-updated'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
      try {
        setData(await api<Overview>('/organization'));
      } catch {
        /* Keep the action error. */
      }
    } finally {
      setPending(false);
    }
  }
  /**
   * Obsługuję powołanie w zakresie organizacji firmy i grup.
   * @param event zdarzenie aplikacji lub interfejsu
   * @param kind rodzaj operacji lub zasobu
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function appointment(event: FormEvent<HTMLFormElement>, kind: string) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    void action('appointments', {
      employeeId: Number(f.get('employeeId')),
      kind,
      departmentId: kind === 'DEPARTMENT_HEAD' ? Number(dept) : null,
      enabled: true,
      expectedRevision: data!.revision,
    });
  }
  /**
   * Usuwam skład zarządu.
   * @param b drugi porównywany obiekt
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function removeBoard(b: Appointment) {
    if (!data) {
      return;
    }
    if (b.userId === data.owner?.userId) {
      void action('owner-board', { enabled: false, expectedRevision: data.revision });
    } else {
      void action('appointments', {
        employeeId: b.employeeId,
        kind: 'BOARD_MEMBER',
        enabled: false,
        expectedRevision: data.revision,
      });
    }
  }
  /**
   * Zapisuję konfigurację i skład grupy.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function groupSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const ids = [...f.keys()].filter((k) => k.startsWith('member-')).map((k) => Number(k.slice(7)));
    if (editing && !editing.canEdit) {
      void action('groups/' + editing.id + '/members', {
        memberIds: ids,
        expectedVersion: editing.version,
      });
      return;
    }
    void action('groups' + (editing ? '/' + editing.id : ''), {
      departmentId: Number(dept),
      name: f.get('name'),
      purpose: f.get('purpose') || null,
      type: f.get('type'),
      leaderEmployeeId: Number(f.get('leader')),
      active: f.has('active'),
      memberIds: ids,
      expectedVersion: editing?.version,
    });
  }
  if (!data) {
    return (
      <>
        <h1>Organizacja</h1>
        {error ? (
          <p className="form-error" role="alert">
            {displayText(error)}
          </p>
        ) : (
          <p>Ładowanie struktury…</p>
        )}
      </>
    );
  }
  const members = [...people];
  for (const m of editing?.members || []) {
    if (!members.some((p) => p.id === m.id)) {
      members.push({ id: m.id, name: m.name, userId: null });
    }
  }
  return (
    <>
      <p className="eyebrow">LUDZIE, ODPOWIEDZIALNOŚĆ I ZESPOŁY</p>
      <h1>Organizacja</h1>
      <p className="muted">
        Właściciel → zarząd → szefowie działów → pracownicy. Lider grupy koordynuje jej skład;
        stanowiska i uprawnienia systemowe są osobnymi ustawieniami.
      </p>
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
      <section className="panel">
        <div className="organization-chain">
          <div>
            <span className="eyebrow">WŁAŚCICIEL</span>
            <h2>{displayText(data.owner?.name || 'Nie wskazano konta właściciela')}</h2>
          </div>
          <span aria-hidden="true">→</span>
          <div>
            <span className="eyebrow">ZARZĄD</span>
            <h2>
              {countLabel(
                data.board.filter((b) => b.active).length,
                'aktywny członek',
                'aktywnych członków',
                'aktywnych członków',
              )}
            </h2>
          </div>
          <span aria-hidden="true">→</span>
          <div>
            <span className="eyebrow">DZIAŁY</span>
            <h2>
              {displayText(countLabel(data.departments.length, 'dział', 'działy', 'działów'))}
            </h2>
          </div>
        </div>
        <p className="muted">
          Administracja jest osobnym działem. Konto administratora oznacza dostęp techniczny; nie
          mianuje automatycznie członkiem zarządu ani szefem działu. Funkcja organizacyjna nie daje
          automatycznie dostępu do płac i haseł. Skład zarządu zmienia właściciel; zgłoszenie
          odwołania przez inne konto wymaga jego zatwierdzenia. Szefów powołuje właściciel lub
          członek zarządu nadzorujący dział.
        </p>
        {data.canManageBoard && data.owner && (
          <div className="owner-board-seat">
            <div>
              <strong>Właściciel w zarządzie</strong>
              <p>
                Możesz równocześnie zasiadać w zarządzie. Odwołanie z zarządu nie odbiera własności
                firmy.
              </p>
            </div>
            <button
              className="secondary-button"
              disabled={pending}
              onClick={() =>
                data.owner?.onBoard
                  ? setOwnerRemoval({
                      userId: data.owner.userId,
                      employeeId: null,
                      name: data.owner.name,
                      active: true,
                    })
                  : void action('owner-board', { enabled: true, expectedRevision: data.revision })
              }
            >
              {data.owner.onBoard
                ? 'Zrezygnuj z funkcji w zarządzie'
                : 'Dołącz jako właściciel do zarządu'}
            </button>
          </div>
        )}
        <h3>Członkowie zarządu</h3>
        {data.board.length === 0 ? (
          <p className="muted">Nie przypisano członków zarządu.</p>
        ) : (
          <ul className="organization-people">
            {data.board.map((b) => (
              <li key={b.userId}>
                <span>
                  {displayText(b.name)}
                  {b.userId === data.owner?.userId && <small>Właściciel · członek zarządu</small>}
                  {!b.active && (
                    <small className="attention-text">
                      Nieaktywna funkcja - sprawdź zatrudnienie i konto
                    </small>
                  )}
                  {b.removalPending && (
                    <small className="attention-text">
                      Wniosek o odwołanie oczekuje na decyzję właściciela
                    </small>
                  )}
                </span>
                {data.canManageBoard ? (
                  <button
                    className="secondary-button"
                    disabled={pending}
                    onClick={() => {
                      setOwnerRemoval(b);
                      setOwnerDecision(null);
                    }}
                  >
                    Odwołaj z zarządu
                  </button>
                ) : (
                  data.canRequestBoardRemoval && (
                    <button
                      className="secondary-button"
                      disabled={pending || b.removalPending}
                      onClick={() => {
                        setRemovalTarget(b);
                        setReason('');
                      }}
                    >
                      Zgłoś odwołanie
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        )}
        {removalTarget && data.canRequestBoardRemoval && (
          <form
            className="board-removal-form"
            onSubmit={(e) => {
              e.preventDefault();
              void action('board-removals', {
                targetUserId: removalTarget.userId,
                reason,
                expectedRevision: data.revision,
              });
            }}
          >
            <h3>Wniosek o odwołanie: {displayText(removalTarget.name)}</h3>
            <p className="muted">Wniosek nie odbiera funkcji. Decyzję podejmie właściciel.</p>
            <label>
              Uzasadnienie
              <textarea
                required
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={pending}
              />
            </label>
            <div className="actions">
              <button
                type="button"
                className="secondary-button"
                disabled={pending}
                onClick={() => setRemovalTarget(null)}
              >
                Anuluj wniosek
              </button>
              <button className="primary-button" disabled={pending || !reason.trim()}>
                Przekaż właścicielowi
              </button>
            </div>
          </form>
        )}
        {ownerRemoval && data.canManageBoard && (
          <section
            className="warning-banner"
            aria-label="Potwierdzenie odwołania przez właściciela"
          >
            <h3>Odwołanie z zarządu: {displayText(ownerRemoval.name)}</h3>
            <p>
              Ta decyzja natychmiast odbierze funkcję i nadzór nad działami. Konto pracownika i
              historia pozostaną. Funkcja właściciela jest niezależna.
            </p>
            <div className="actions">
              <button
                className="secondary-button"
                disabled={pending}
                onClick={() => setOwnerRemoval(null)}
              >
                Anuluj odwołanie
              </button>
              <button
                className="primary-button"
                disabled={pending}
                onClick={() => removeBoard(ownerRemoval)}
              >
                Potwierdzam jako właściciel
              </button>
            </div>
          </section>
        )}
        {data.canManageBoard && (
          <form onSubmit={(e) => appointment(e, 'BOARD_MEMBER')}>
            <fieldset disabled={pending} className="form-grid">
              <label>
                Nowy członek zarządu
                <select name="employeeId" required defaultValue="">
                  <option value="">Wybierz pracownika z aktywnym kontem</option>
                  {boardPeople
                    .filter((p) => p.userId && !data.board.some((b) => b.employeeId === p.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {displayText(p.name)} · ID {p.id}
                      </option>
                    ))}
                </select>
              </label>
              <button className="primary-button">Powołaj do zarządu</button>
            </fieldset>
          </form>
        )}
      </section>
      <section className="panel board-removal-requests">
        <h2>Wnioski o odwołanie z zarządu</h2>
        <p className="muted">
          {data.canManageBoard
            ? 'Tylko Twoje zatwierdzenie jako właściciela zmienia skład zarządu.'
            : 'Widzisz swoje zgłoszenia. Funkcja pozostaje do czasu decyzji właściciela.'}
        </p>
        {!data.boardRemovalRequests.length ? (
          <p className="muted">Brak wniosków.</p>
        ) : (
          data.boardRemovalRequests.map((r) => (
            <article key={r.id}>
              <div className="section-heading">
                <h3>{r.target}</h3>
                <span>
                  {(
                    {
                      PENDING: 'Oczekuje na właściciela',
                      APPROVED: 'Zatwierdzony',
                      REJECTED: 'Odrzucony',
                      CANCELLED: 'Zamknięty - powołanie zmieniono',
                    } as Record<string, string>
                  )[r.status] || r.status}
                </span>
              </div>
              <p>{displayText(r.reason)}</p>
              <small>
                Zgłaszający: {r.requester} ·{' '}
                {new Date(
                  /Z$/.test(r.requestedAt) ? r.requestedAt : r.requestedAt + 'Z',
                ).toLocaleString('pl-PL')}
              </small>
              {r.decidedBy && <small>Decyzja: {r.decidedBy}</small>}
              {data.canManageBoard && r.status === 'PENDING' && (
                <div className="actions">
                  <button
                    className="secondary-button"
                    disabled={pending}
                    onClick={() =>
                      void action('board-removals/' + r.id + '/decision', {
                        approved: false,
                        expectedRevision: data.revision,
                      })
                    }
                  >
                    Odrzuć wniosek
                  </button>
                  <button
                    className="primary-button"
                    disabled={pending}
                    onClick={() => {
                      setOwnerDecision(r);
                      setOwnerRemoval(null);
                    }}
                  >
                    Rozpatrz odwołanie
                  </button>
                </div>
              )}
            </article>
          ))
        )}
        {ownerDecision && data.canManageBoard && (
          <section className="warning-banner" aria-label="Decyzja właściciela o wniosku">
            <h3>Zatwierdzasz odwołanie: {ownerDecision.target}</h3>
            <p>
              Wniosek złożył(a): {ownerDecision.requester}. Dopiero teraz funkcja i nadzór nad
              działami zostaną odebrane.
            </p>
            <div className="actions">
              <button
                className="secondary-button"
                disabled={pending}
                onClick={() => setOwnerDecision(null)}
              >
                Wróć do wniosku
              </button>
              <button
                className="primary-button"
                disabled={pending}
                onClick={() =>
                  void action('board-removals/' + ownerDecision.id + '/decision', {
                    approved: true,
                    expectedRevision: data.revision,
                  })
                }
              >
                Zatwierdzam odwołanie jako właściciel
              </button>
            </div>
          </section>
        )}
      </section>
      <section className="panel">
        <h2>Działy i szefowie</h2>
        <div className="department-tools">
          {data.departments.map((d) => (
            <article className="organization-department" key={d.id}>
              <h3>{displayText(d.name)}</h3>
              <p className="muted">Nadzór: {d.boardName || 'Właściciel / nieprzypisany zarząd'}</p>
              {d.heads.length ? (
                d.heads.map((h) => (
                  <p key={h.userId}>
                    <strong>{displayText(h.name)}</strong>
                    {!h.active && (
                      <small className="attention-text">
                        Nieaktywna funkcja - brak bieżącego przypisania lub aktywnego konta
                      </small>
                    )}
                  </p>
                ))
              ) : (
                <p className="muted">Nie wskazano szefa działu.</p>
              )}
            </article>
          ))}
        </div>
        <label className="role-label">
          Dział do konfiguracji
          <select
            disabled={pending}
            value={dept}
            onChange={(e) => {
              setDept(e.target.value);
              setEditing(null);
              setCreating(false);
              setMemberSearch('');
            }}
          >
            {data.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {displayText(d.name)}
              </option>
            ))}
          </select>
        </label>
        {data.canManageSupervision && selected && (
          <form
            key={'supervision-' + dept + '-' + data.revision}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void action('supervision', {
                departmentId: Number(dept),
                boardUserId: f.get('board') ? Number(f.get('board')) : null,
                expectedRevision: data.revision,
              });
            }}
          >
            <fieldset disabled={pending} className="form-grid">
              <label>
                Członek zarządu nadzorujący dział
                <select name="board" defaultValue={selected.boardUserId || ''}>
                  <option value="">Bez przypisania - nadzór właściciela</option>
                  {data.board
                    .filter((b) => b.active)
                    .map((b) => (
                      <option key={b.userId} value={b.userId}>
                        {displayText(b.name)}
                      </option>
                    ))}
                </select>
              </label>
              <button className="secondary-button">Zapisz nadzór działu</button>
            </fieldset>
          </form>
        )}
        {selected?.canManageHeads && (
          <>
            <ul className="organization-people">
              {selected.heads.map((h) => (
                <li key={h.userId}>
                  {displayText(h.name)}
                  <button
                    className="secondary-button"
                    disabled={pending}
                    onClick={() =>
                      void action('appointments', {
                        employeeId: h.employeeId,
                        kind: 'DEPARTMENT_HEAD',
                        departmentId: Number(dept),
                        enabled: false,
                        expectedRevision: data.revision,
                      })
                    }
                  >
                    Odwołaj szefa działu
                  </button>
                </li>
              ))}
            </ul>
            <form key={dept} onSubmit={(e) => appointment(e, 'DEPARTMENT_HEAD')}>
              <fieldset disabled={pending} className="form-grid">
                <label>
                  Nowy szef działu
                  <select name="employeeId" required defaultValue="">
                    <option value="">Wybierz pracownika tego działu z aktywnym kontem</option>
                    {people
                      .filter((p) => p.userId && !selected.heads.some((h) => h.employeeId === p.id))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {displayText(p.name)} · ID {p.id}
                        </option>
                      ))}
                  </select>
                </label>
                <button className="primary-button">Powołaj szefa działu</button>
              </fieldset>
            </form>
          </>
        )}
      </section>
      <section ref={groupsPanel} tabIndex={-1} aria-label="Grupy działu" className="panel">
        <div className="section-heading">
          <h2>Grupy działu {displayText(selected?.name)}</h2>
          {selected?.canManageGroups && (
            <button
              className="primary-button"
              onClick={() => {
                setCreating(true);
                setEditing(null);
                setMemberSearch('');
              }}
            >
              + Utwórz grupę
            </button>
          )}
        </div>
        <p className="muted">
          Zespół, grupa projektowa lub grupa obowiązków. Członkowie mogą należeć do kilku grup.
          Lider jest zawsze członkiem swojej grupy i nie otrzymuje przez to praw HR ani
          administracyjnych.
        </p>
        {data.groups.filter((g) => g.departmentId === Number(dept)).length === 0 && (
          <p className="muted">Brak dostępnych grup w tym dziale.</p>
        )}
        {data.groups
          .filter((g) => g.departmentId === Number(dept))
          .map((g) => (
            <article className="work-group" key={g.id}>
              <div className="section-heading">
                <h3>
                  {displayText(g.name)} ·{' '}
                  {g.type === 'PROJECT' ? 'Projekt' : g.type === 'DUTY' ? 'Obowiązki' : 'Zespół'}
                </h3>
                {(g.canEdit || g.canEditMembers) && (
                  <button
                    className="secondary-button"
                    disabled={pending}
                    onClick={() => {
                      setEditing(g);
                      setCreating(false);
                      setMemberSearch('');
                    }}
                  >
                    Edytuj {g.canEdit ? 'grupę' : 'skład'}
                  </button>
                )}
              </div>
              <p>{g.purpose}</p>
              <p>
                <strong>Lider: {g.leader}</strong> · {g.active ? 'Aktywna' : 'Zarchiwizowana'}
              </p>
              {g.active && !g.leaderEligible && (
                <p className="warning-banner">
                  Lider nie jest obecnie zatrudniony w dziale grupy. Uprawnienia lidera nie działają
                  - wyznacz nową osobę.
                </p>
              )}
              <ul className="member-chips">
                {g.members.map((m) => (
                  <li key={m.id}>
                    {displayText(m.name)}
                    {!m.eligible ? ' · poza aktualnym działem' : ''}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        {(creating || editing) && (
          <form key={editing?.id || 'new'} className="position-form" onSubmit={groupSave}>
            <h3>{editing ? 'Edycja grupy' : 'Nowa grupa'}</h3>
            <fieldset disabled={pending}>
              {(!editing || editing.canEdit) && (
                <>
                  <div className="form-grid">
                    <label>
                      Nazwa grupy *
                      <input
                        name="name"
                        required
                        maxLength={160}
                        defaultValue={editing?.name || ''}
                      />
                    </label>
                    <label>
                      Rodzaj grupy
                      <select name="type" defaultValue={editing?.type || 'TEAM'}>
                        <option value="TEAM">Zespół</option>
                        <option value="PROJECT">Projekt</option>
                        <option value="DUTY">Obowiązki</option>
                      </select>
                    </label>
                    <label>
                      Lider grupy *
                      <select name="leader" required defaultValue={editing?.leaderEmployeeId || ''}>
                        <option value="">Wybierz osobę z działu</option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {displayText(p.name)}
                          </option>
                        ))}
                        {editing && !people.some((p) => p.id === editing.leaderEmployeeId) && (
                          <option value={editing.leaderEmployeeId}>
                            {editing.leader} - poza aktualnym działem
                          </option>
                        )}
                      </select>
                    </label>
                  </div>
                  <label>
                    Cel / obowiązki
                    <textarea
                      name="purpose"
                      maxLength={2000}
                      defaultValue={editing?.purpose || ''}
                    />
                  </label>
                  <label className="checkbox-label">
                    <input type="checkbox" name="active" defaultChecked={editing?.active ?? true} />
                    Grupa aktywna
                  </label>
                </>
              )}
              <h3>Skład grupy</h3>
              <label>
                Szukaj członka
                <input
                  type="search"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Imię lub nazwisko"
                />
              </label>
              <div className="group-member-picker">
                {members.map((p) => (
                  <label
                    key={p.id}
                    className="checkbox-label"
                    hidden={
                      !p.name.toLocaleLowerCase('pl').includes(memberSearch.toLocaleLowerCase('pl'))
                    }
                  >
                    <input
                      type="checkbox"
                      name={'member-' + p.id}
                      defaultChecked={editing?.members.some((m) => m.id === p.id) ?? false}
                    />
                    {displayText(p.name)}
                    {!people.some((m) => m.id === p.id) &&
                      ' - poza aktualnym działem; usuń ze składu'}
                  </label>
                ))}
              </div>
              <p className="muted">
                Lider zostanie automatycznie dołączony. Aktywny skład musi mieścić się w bieżącym
                dziale i okresie zatrudnienia. Archiwizacja zachowuje dotychczasowy skład i
                historię.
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
              >
                Anuluj edycję grupy
              </button>
              <button className="primary-button" disabled={pending}>
                Zapisz grupę
              </button>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
