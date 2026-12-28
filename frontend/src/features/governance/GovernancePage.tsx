import { displayText } from '@/lib/displayText';
import { UpdatesPanel } from './UpdatesPanel';
import { BackupsPanel } from './BackupsPanel';
import { AccountPermissionsPanel } from './AccountPermissionsPanel';
import type { SessionUser } from '@/features/identity/auth';
import { ChatSettings } from '@/features/messaging/ChatSettings';
import {
  ConfigurationWarnings,
  type ConfigurationWarning,
} from '@/components/ui/ConfigurationWarnings';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Module {
  code: string;
  name: string;
  implemented: boolean;
  active: boolean;
}
interface Permission {
  code: string;
  moduleCode: string;
  label: string;
  delegable: boolean;
  implemented: boolean;
}
interface Department {
  id: number;
  name: string;
  revision: number;
}
interface Rule {
  id: number;
  departmentId: number;
  categoryId: number;
  maxAmount: number | null;
  active: boolean;
  version: string;
}
interface Config {
  warnings: ConfigurationWarning[];
  modules: Module[];
  permissions: Permission[];
  departments: Department[];
  pools: { departmentId: number; code: string; enabled: boolean; delegateToHeads: boolean }[];
  categories: { id: number; code: string; name: string }[];
  approvers: { id: number; name: string; username: string }[];
  rules: Rule[];
  ruleApprovers: { ruleId: number; userId: number }[];
}
const sections = [
  {
    id: 'updates',
    label: 'Aktualizacje systemu',
    description: 'Wersje lokalne, stan repozytorium i szkielet przyszłego wdrażania.',
  },
  {
    id: 'backups',
    label: 'Kopie i odzyskiwanie',
    description: 'Archiwa, odtwarzanie, harmonogram i przerwy techniczne.',
  },
  {
    id: 'overview',
    label: 'Przegląd',
    description: 'Stan konfiguracji i sprawy wymagające uwagi.',
  },
  {
    id: 'accounts',
    label: 'Uprawnienia kont',
    description: 'Dostęp administratorów ustalany przez właściciela.',
  },
  {
    id: 'pools',
    label: 'Uprawnienia działów',
    description: 'Pule praw i zakres delegowania kierownikom.',
  },
  {
    id: 'orders',
    label: 'Zamówienia',
    description: 'Kategorie zakupów, limity i osoby zatwierdzające.',
  },
  {
    id: 'catalog',
    label: 'Moduły i uprawnienia',
    description: 'Katalog funkcji oraz planowane rozszerzenia.',
  },
  {
    id: 'chat',
    label: 'Komunikator',
    description: 'Okres przechowywania wiadomości i załączników.',
  },
] as const;
/**
 * Buduję widok katalogu uprawnień i zasad zamówień i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola user.
 * @returns elementy React składające się na opisany widok
 */
export function GovernancePage({ user }: { user: SessionUser }) {
  const [view, setView] = useState<string>(user.canManageAccess ? 'overview' : 'backups');
  const [data, setData] = useState<Config | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false),
    [dept, setDept] = useState(''),
    [editing, setEditing] = useState<Rule | null>(null),
    [poolRevision, setPoolRevision] = useState(0);
  useEffect(() => {
    if (!user.canManageAccess) {
      setData({
        warnings: [],
        modules: [],
        permissions: [],
        departments: [],
        pools: [],
        categories: [],
        approvers: [],
        rules: [],
        ruleApprovers: [],
      });
      return;
    }
    let active = true;
    api<Config>('/governance')
      .then((d) => {
        if (active) {
          setData(d);
          setDept(String(d.departments[0]?.id || ''));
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
  }, []);
  /**
   * Obsługuję zatwierdzenie formularza katalogu uprawnień i zasad zamówień.
   * @param event zdarzenie aplikacji lub interfejsu
   * @param path ścieżka pliku lub adres zasobu
   * @param body dane operacji opisane przez typ (f:FormData)=>unknown
   * @returns Promise zakończenia operacji
   */
  async function submit(
    event: FormEvent<HTMLFormElement>,
    path: string,
    body: (f: FormData) => unknown,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutate('/governance/' + path, body(new FormData(form)));
      setData(await api<Config>('/governance'));
      setPoolRevision((x) => x + 1);
      setEditing(null);
      form.reset();
      setNotice('Zapisano konfigurację.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
    } finally {
      setPending(false);
    }
  }
  if (!data) {
    return (
      <>
        <h1>Administracja</h1>
        {error ? (
          <p className="form-error" role="alert">
            {displayText(error)}
          </p>
        ) : (
          <p>Ładowanie konfiguracji…</p>
        )}
      </>
    );
  }
  const selected = data.departments.find((d) => d.id === Number(dept));
  const eligible = data.permissions.filter(
    (p) =>
      p.delegable &&
      p.implemented &&
      data.modules.some((m) => m.code === p.moduleCode && m.implemented && m.active),
  );
  return (
    <>
      <p className="eyebrow">ZARZĄDZANIE SYSTEMEM</p>
      <h1>Administracja</h1>
      <p className="muted">
        Wybierz obszar konfiguracji. Każda sekcja ma własne ustawienia i formularze zapisu.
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
      <div className="admin-layout">
        <nav className="admin-navigation" aria-label="Sekcje administracji">
          {sections
            .filter(
              (s) =>
                (s.id !== 'accounts' || user.role === 'OWNER') &&
                (!['backups', 'updates'].includes(s.id) || user.canReadBackups) &&
                (user.canManageAccess || ['backups', 'updates'].includes(s.id)),
            )
            .map((section) => (
              <button
                type="button"
                key={section.id}
                disabled={pending}
                aria-current={view === section.id ? 'page' : undefined}
                onClick={() => {
                  setView(section.id);
                  setError('');
                  setNotice('');
                }}
              >
                <strong>{displayText(section.label)}</strong>
                <span>{displayText(section.description)}</span>
                {section.id === 'overview' && data.warnings.length > 0 && (
                  <small>Ostrzeżenia: {data.warnings.length}</small>
                )}
              </button>
            ))}
        </nav>
        <div className="admin-content">
          <div hidden={view !== 'overview'}>
            <section className="panel">
              <p className="eyebrow">CENTRUM KONFIGURACJI</p>
              <h2>Przegląd administracji</h2>
              <p className="muted">Wybierz obszar z menu lub skorzystaj ze skrótów poniżej.</p>
              <div className="admin-summary">
                <div>
                  <strong>{displayText(data.departments.length)}</strong>
                  <span>Działy</span>
                </div>
                <div>
                  <strong>{data.modules.filter((m) => m.implemented && m.active).length}</strong>
                  <span>Aktywne moduły</span>
                </div>
                <div>
                  <strong>{data.rules.filter((r) => r.active).length}</strong>
                  <span>Aktywne zasady zamówień</span>
                </div>
              </div>
              {data.warnings.length === 0 ? (
                <p className="form-success">
                  Brak ostrzeżeń dotyczących dostępności czynności w działach.
                </p>
              ) : (
                <ConfigurationWarnings warnings={data.warnings} />
              )}
              <div className="admin-shortcuts">
                {sections
                  .filter(
                    (s) =>
                      s.id !== 'overview' &&
                      (s.id !== 'accounts' || user.role === 'OWNER') &&
                      (!['backups', 'updates'].includes(s.id) || user.canReadBackups),
                  )
                  .map((s) => (
                    <button type="button" key={s.id} onClick={() => setView(s.id)}>
                      <strong>
                        {displayText(s.label)}
                        <span aria-hidden="true"> →</span>
                      </strong>
                      <span>{displayText(s.description)}</span>
                    </button>
                  ))}
              </div>
            </section>
          </div>
          {view === 'updates' && user.canReadBackups && <UpdatesPanel />}
          {view === 'chat' && <ChatSettings />}
          {view === 'backups' && user.canReadBackups && <BackupsPanel />}
          {user.role === 'OWNER' && view === 'accounts' && <AccountPermissionsPanel />}
          <div hidden={view !== 'catalog'}>
            <section className="panel">
              <h2>Katalog modułów i uprawnień</h2>
              <p className="muted">
                Nowy wpis jest planowany. Prawo będzie dostępne po dodaniu jego obsługi w aplikacji.
                Prawa HR i administracji pozostają niedelegowalne; czaty używają członkostwa.
              </p>
              {data.modules.map((m) => (
                <details key={m.code}>
                  <summary>
                    {displayText(m.name)} · {m.implemented ? 'Zarejestrowany' : 'Planowany'}
                  </summary>
                  <ul>
                    {data.permissions
                      .filter((p) => p.moduleCode === m.code)
                      .map((p) => (
                        <li key={p.code}>
                          {displayText(p.label)}{' '}
                          <small>
                            ({p.code}) ·{' '}
                            {p.implemented
                              ? p.delegable
                                ? 'Dostępne w pulach'
                                : 'Niedelegowalne'
                              : 'Oczekuje na implementację'}
                          </small>
                        </li>
                      ))}
                  </ul>
                </details>
              ))}
              <form
                onSubmit={(e) =>
                  submit(e, 'modules', (f) => ({ code: f.get('code'), name: f.get('name') }))
                }
              >
                <fieldset disabled={pending} className="form-grid">
                  <label>
                    Kod nowego modułu
                    <input
                      name="code"
                      pattern="[a-z][a-z0-9_]{1,35}"
                      required
                      placeholder="machines"
                    />
                  </label>
                  <label>
                    Nazwa modułu
                    <input name="name" required maxLength={160} />
                  </label>
                  <button className="secondary-button">Dodaj planowany moduł</button>
                </fieldset>
              </form>
              <form
                onSubmit={(e) =>
                  submit(e, 'permissions', (f) => ({
                    moduleCode: f.get('moduleCode'),
                    action: f.get('action'),
                    label: f.get('label'),
                  }))
                }
              >
                <fieldset disabled={pending} className="form-grid">
                  <label>
                    Planowany moduł
                    <select name="moduleCode" required>
                      <option value="">Wybierz</option>
                      {data.modules
                        .filter((m) => !m.implemented)
                        .map((m) => (
                          <option key={m.code} value={m.code}>
                            {displayText(m.name)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Kod czynności
                    <input
                      name="action"
                      pattern="[a-z][a-z0-9_]{1,35}"
                      required
                      placeholder="operate"
                    />
                  </label>
                  <label>
                    Nazwa przywileju
                    <input name="label" required maxLength={200} />
                  </label>
                  <button className="secondary-button">Dodaj planowane uprawnienie</button>
                </fieldset>
              </form>
            </section>
          </div>
          <div hidden={view !== 'pools'}>
            <section className="panel">
              <h2>Pula przywilejów działu</h2>
              <ConfigurationWarnings
                warnings={data.warnings.filter((w) => w.departmentId === Number(dept))}
              />
              <label className="role-label">
                Dział do konfiguracji
                <select
                  value={dept}
                  onChange={(e) => {
                    setDept(e.target.value);
                    setPoolRevision((x) => x + 1);
                  }}
                >
                  {data.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {displayText(d.name)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">
                „Dostępne w dziale” udostępnia prawo stanowiskom. „Kierownik może nadawać” przyznaje
                je kierownikom i pozwala im delegować je dalej. Indywidualne zakazy nadal
                obowiązują. Wyłączenie puli odbiera nadania ze stanowisk; istniejące zakazy
                pozostają.
              </p>
              <form
                key={dept + '-' + poolRevision}
                onSubmit={(e) =>
                  submit(e, 'pools/' + dept, (f) => ({
                    expectedRevision: selected?.revision,
                    entries: eligible.map((p) => ({
                      code: p.code,
                      enabled: f.has('enabled-' + p.code),
                      delegateToHeads: f.has('delegate-' + p.code),
                    })),
                  }))
                }
              >
                <fieldset disabled={pending}>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Przywilej</th>
                          <th>Dostępne w dziale</th>
                          <th>Kierownik może nadawać</th>
                        </tr>
                      </thead>
                      <tbody>
                        {eligible.map((p) => {
                          const row = data.pools.find(
                            (x) => x.departmentId === Number(dept) && x.code === p.code,
                          );
                          return (
                            <tr key={p.code}>
                              <td>{displayText(p.label)}</td>
                              <td>
                                <input
                                  type="checkbox"
                                  aria-label={displayText('Dostępne w dziale: ' + p.label)}
                                  name={'enabled-' + p.code}
                                  defaultChecked={row?.enabled ?? false}
                                />
                              </td>
                              <td>
                                <input
                                  type="checkbox"
                                  aria-label={displayText('Kierownik może nadawać: ' + p.label)}
                                  name={'delegate-' + p.code}
                                  defaultChecked={row?.delegateToHeads ?? false}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <button className="primary-button">Zapisz pulę działu</button>
                </fieldset>
              </form>
            </section>
          </div>
          <div hidden={view !== 'orders'}>
            <section className="panel">
              <h2>Zasady zamówień</h2>
              <p className="muted">
                Brak aktywnej zasady blokuje zamawianie w danej kategorii. Kwoty i limity w PLN.
                Zatwierdza jedna wskazana osoba, zawsze inna niż wnioskodawca. Przed decyzją
                sprawdzamy aktualną zasadę i zatrudnienie.
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Dział / kategoria</th>
                      <th>Limit / status</th>
                      <th>Zatwierdzający</th>
                      <th>Edycja</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rules.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {displayText(data.departments.find((d) => d.id === r.departmentId)?.name)}{' '}
                          / {displayText(data.categories.find((c) => c.id === r.categoryId)?.name)}
                        </td>
                        <td>
                          {r.maxAmount ?? 'Bez limitu'} PLN · {r.active ? 'Aktywna' : 'Nieaktywna'}
                        </td>
                        <td>
                          {displayText(
                            data.ruleApprovers
                              .filter((a) => a.ruleId === r.id)
                              .map(
                                (a) =>
                                  data.approvers.find((u) => u.id === a.userId)?.name ||
                                  'Osoba niedostępna - popraw zasadę',
                              )
                              .join(', '),
                          )}
                        </td>
                        <td>
                          <button
                            className="secondary-button"
                            disabled={pending}
                            onClick={() => setEditing(r)}
                          >
                            Edytuj zasadę
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <form
                key={editing?.id || 'new'}
                onSubmit={(e) =>
                  submit(e, 'rules', (f) => ({
                    departmentId: Number(f.get('departmentId')),
                    categoryId: Number(f.get('categoryId')),
                    maxAmount: f.get('maxAmount') ? String(f.get('maxAmount')) : null,
                    active: f.has('active'),
                    approverIds: data.approvers
                      .filter((u) => f.has('approver-' + u.id))
                      .map((u) => u.id),
                    expectedVersion: editing?.version,
                  }))
                }
              >
                <h3>{editing ? 'Edycja zasady' : 'Nowa zasada'}</h3>
                <fieldset disabled={pending}>
                  <div className="form-grid">
                    <label>
                      Dział zamawiający
                      <select
                        name="departmentId"
                        defaultValue={editing?.departmentId || ''}
                        required
                      >
                        {!editing && <option value="">Wybierz</option>}
                        {data.departments
                          .filter((d) => !editing || d.id === editing.departmentId)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {displayText(d.name)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Kategoria zakupów
                      <select name="categoryId" defaultValue={editing?.categoryId || ''} required>
                        {!editing && <option value="">Wybierz</option>}
                        {data.categories
                          .filter((c) => !editing || c.id === editing.categoryId)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {displayText(c.name)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Maksymalna wartość zamówienia (PLN)
                      <input
                        type="number"
                        name="maxAmount"
                        min="0.0001"
                        step="0.0001"
                        defaultValue={editing?.maxAmount ?? ''}
                        placeholder="Puste = bez limitu"
                      />
                    </label>
                  </div>
                  <h3>Osoby z księgowości uprawnione do decyzji</h3>
                  {data.approvers.length === 0 ? (
                    <p className="form-error">
                      Brak aktywnych kont powiązanych z pracownikami księgowości. Najpierw dodaj
                      pracownika z kontem lub zmień jego dział.
                    </p>
                  ) : (
                    data.approvers.map((u) => (
                      <label className="checkbox-label" key={u.id}>
                        <input
                          type="checkbox"
                          name={'approver-' + u.id}
                          defaultChecked={
                            !!editing &&
                            data.ruleApprovers.some(
                              (a) => a.ruleId === editing.id && a.userId === u.id,
                            )
                          }
                        />
                        {displayText(u.name)} ({u.username})
                      </label>
                    ))
                  )}
                  <label className="checkbox-label">
                    <input type="checkbox" name="active" defaultChecked={editing?.active ?? true} />
                    Zasada aktywna
                  </label>
                  <div className="actions">
                    {editing && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setEditing(null)}
                      >
                        Anuluj edycję
                      </button>
                    )}
                    <button className="primary-button" disabled={!data.approvers.length}>
                      Zapisz zasadę
                    </button>
                  </div>
                </fieldset>
              </form>
              <form
                onSubmit={(e) =>
                  submit(e, 'categories', (f) => ({ code: f.get('code'), name: f.get('name') }))
                }
              >
                <h3>Nowa kategoria zakupów</h3>
                <fieldset disabled={pending} className="form-grid">
                  <label>
                    Kod kategorii
                    <input
                      name="code"
                      pattern="[A-Z][A-Z0-9_]{1,59}"
                      required
                      placeholder="OFFICE_EQUIPMENT"
                    />
                  </label>
                  <label>
                    Nazwa kategorii
                    <input name="name" maxLength={160} required />
                  </label>
                  <button className="secondary-button">Dodaj kategorię</button>
                </fieldset>
              </form>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
