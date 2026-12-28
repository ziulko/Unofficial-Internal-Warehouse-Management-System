import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Archive {
  id: string;
  file: string;
  createdAt?: string;
  actor?: string;
  database?: string;
  size: number;
  validation: string;
  validatedAt?: string;
}
interface Settings {
  version: number;
  enabled: boolean;
  time: string;
  windowMinutes: number;
  keepCount: number;
  deferredSlot?: string;
  changedBy?: string;
}
interface Operation {
  id?: string;
  status?: string;
  type?: string;
  message?: string;
  finishedAt?: string;
  actor?: { name: string };
}
interface Panel {
  online: boolean;
  maintenance: { active: boolean; adminAllowed: boolean; endsAt: string };
  settings: Settings;
  catalog: { items: Archive[] };
  job: Operation;
  history: { items: Operation[] };
  permissions: { create: boolean; restore: boolean; configure: boolean };
}
/**
 * Formatuję datę kopii w lokalnej strefie przeglądarki.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns polski opis daty i godziny albo Brak danych, jeśli wartości nie podano
 */
const date = (value?: string) => (value ? new Date(value).toLocaleString('pl-PL') : 'Brak danych');
const labels: Record<string, string> = {
  passed: 'Pełna walidacja zakończona',
  integrity_only: 'Integralność poprawna, wymaga próby odtworzenia',
  failed: 'Walidacja nieudana',
  queued: 'W kolejce',
  running: 'W trakcie',
  interrupted: 'Operacja przerwana',
};
/**
 * Buduję widok kopii i odzyskiwania i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function BackupsPanel() {
  const [data, setData] = useState<Panel>(),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [tab, setTab] = useState('archives'),
    [selection, setSelection] = useState<Archive>(),
    [action, setAction] = useState(''),
    [pending, setPending] = useState(false);
  /**
   * Wczytuję dane kopii i odzyskiwania.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function load() {
    try {
      setData(await api<Panel>('/operations'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie mogę odczytać stanu kopii.');
    }
  }
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, []);
  /**
   * Obsługuję zatwierdzenie formularza kopii i odzyskiwania.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      fields = new FormData(form);
    setPending(true);
    setError('');
    try {
      if (action === 'settings' || action === 'defer') {
        await mutate('/operations/' + action, {
          password: fields.get('password'),
          expectedVersion: data?.settings.version,
          settings: {
            enabled: fields.has('enabled'),
            time: fields.get('time'),
            windowMinutes: Number(fields.get('windowMinutes')),
            keepCount: Number(fields.get('keepCount')),
          },
        });
      } else {
        await mutate('/operations/jobs', {
          type: action,
          archiveId: selection?.id,
          password: fields.get('password'),
          confirmation: action === 'restore' ? fields.get('confirmation') : 'POTWIERDZ',
        });
      }
      setNotice(
        action === 'defer'
          ? 'Najbliższy termin odroczono o 24 godziny.'
          : action === 'settings'
            ? 'Zapisano ustawienia.'
            : 'Zlecenie przyjęte. Postęp jest dostępny w historii operacji.',
      );
      setAction('');
      form.reset();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Operacja nie powiodła się.');
    } finally {
      setPending(false);
    }
  }
  if (!data) {
    return (
      <section className="panel">
        <h2>Kopie i odzyskiwanie</h2>
        <p role="status">{displayText(error || 'Ładowanie stanu... ')}</p>
      </section>
    );
  }
  const busy = !data.online || ['running', 'queued'].includes(data.job.status || '');
  return (
    <section className="panel backups-panel">
      <header className="profile-section-heading">
        <span className="section-kicker">CIĄGŁOŚĆ PRACY</span>
        <h2>Kopie i odzyskiwanie</h2>
        <p>
          Chronię bazę, załączniki i konfigurację. Wybieram punkt odtworzenia oraz kontroluję
          planowane przerwy.
        </p>
      </header>
      <div className="backup-summary">
        <div>
          <span className={'backup-dot ' + (data.online ? 'good' : 'bad')} />
          <strong>{data.online ? 'Agent dostępny' : 'Agent niedostępny'}</strong>
        </div>
        <div>
          <strong>{data.catalog.items.length}</strong>
          <span>kopii w katalogu</span>
        </div>
        <div>
          <strong>{data.settings.time || '00:00'}</strong>
          <span>codziennie, Europe/Warsaw</span>
        </div>
      </div>
      {data.maintenance.active && (
        <p className="warning-banner" role="status">
          Trwa przerwa techniczna. Planowane zakończenie: {date(data.maintenance.endsAt)}.{' '}
          {data.maintenance.adminAllowed
            ? 'Dostęp pozostaje dostępny tylko dla uprawnionych administratorów i właściciela.'
            : 'Logowanie jest wstrzymane.'}
        </p>
      )}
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
      <nav className="backup-tabs" aria-label="Obszary kopii">
        {[
          ['archives', 'Archiwa'],
          ['schedule', 'Harmonogram'],
          ['history', 'Operacje i plan awaryjny'],
        ].map(([key, label]) => (
          <button
            type="button"
            className={tab === key ? 'primary-button' : 'secondary-button'}
            aria-pressed={tab === key}
            key={key}
            onClick={() => setTab(key)}
          >
            {displayText(label)}
          </button>
        ))}
      </nav>
      {tab === 'archives' && (
        <>
          <div className="section-heading">
            <div>
              <h3>Dostępne kopie</h3>
              <p className="muted">
                Pełna walidacja obejmuje rzeczywiste odtworzenie i kontrolę danych oraz plików.
              </p>
            </div>
            <button
              className="primary-button"
              disabled={busy || !data.permissions.create}
              onClick={() => {
                setSelection(undefined);
                setAction('create');
              }}
            >
              Utwórz kopię
            </button>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Wybór</th>
                  <th>Kopia i autor</th>
                  <th>Rozmiar</th>
                  <th>Walidacja</th>
                </tr>
              </thead>
              <tbody>
                {data.catalog.items.map((item) => (
                  <tr
                    key={item.file}
                    className={selection?.file === item.file ? 'backup-selected' : ''}
                  >
                    <td>
                      <input
                        aria-label={displayText('Wybierz kopię ' + date(item.createdAt))}
                        type="radio"
                        name="backup"
                        checked={selection?.file === item.file}
                        disabled={!item.id || item.validation === 'failed' || pending}
                        onChange={() => setSelection(item)}
                      />
                    </td>
                    <td>
                      <strong>{date(item.createdAt)}</strong>
                      <small>{item.actor || 'Autor niedostępny'}</small>
                      <code>{item.id || item.file}</code>
                    </td>
                    <td>{(item.size / 1048576).toFixed(2)} MiB</td>
                    <td>
                      <span className={'backup-validation ' + item.validation}>
                        {labels[item.validation] || item.validation}
                      </span>
                      <small>
                        {item.validatedAt ? date(item.validatedAt) : 'Brak pełnego testu'}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.catalog.items.length && (
              <p className="empty-state">
                Brak kopii. Pierwszą utworzę ręcznie lub zgodnie z harmonogramem.
              </p>
            )}
          </div>
          <div className="actions backup-actions">
            <button
              className="secondary-button"
              disabled={busy || !selection || !data.permissions.create}
              onClick={() => setAction('validate')}
            >
              Sprawdź wybraną kopię
            </button>
            <button
              className="secondary-button"
              disabled={busy || !selection || !data.permissions.restore}
              onClick={() => setAction('restore')}
            >
              Odtwórz wybraną kopię
            </button>
          </div>
        </>
      )}
      {tab === 'schedule' && (
        <>
          <h3>Plan kopii i przerw</h3>
          <p>
            Domyślna przerwa trwa od 00:00 do 01:00, nawet jeśli kopia zakończy się wcześniej. Po
            błędzie lub dłuższej operacji blokada pozostaje do wyjaśnienia. Termin odnoszę do czasu
            Europe/Warsaw.
          </p>
          <div className="backup-facts">
            <div>
              <span>Harmonogram</span>
              <strong>{data.settings.enabled ? 'Włączony' : 'Wyłączony'}</strong>
            </div>
            <div>
              <span>Długość przerwy</span>
              <strong>{data.settings.windowMinutes} minut</strong>
            </div>
            <div>
              <span>Zachowywane kopie</span>
              <strong>{data.settings.keepCount}</strong>
            </div>
            <div>
              <span>Odroczony termin</span>
              <strong>{date(data.settings.deferredSlot)}</strong>
            </div>
          </div>
          <div className="actions backup-actions">
            <button
              className="secondary-button"
              disabled={busy || !data.permissions.configure}
              onClick={() => setAction('settings')}
            >
              Zmień harmonogram
            </button>
            <button
              className="secondary-button"
              disabled={busy || !data.permissions.configure || data.maintenance.active}
              onClick={() => setAction('defer')}
            >
              Odłóż najbliższą kopię o 24 h
            </button>
          </div>
          <p className="muted">
            Odroczenie dotyczy jednej nocy. Nie przesuwam ponownie tego samego terminu i nie
            wyłączam kolejnych kopii.
          </p>
        </>
      )}
      {tab === 'history' && (
        <>
          <h3>Ostatnia operacja</h3>
          <div className="backup-facts">
            <div>
              <span>Rodzaj</span>
              <strong>
                {(
                  {
                    create: 'Tworzenie kopii',
                    validate: 'Walidacja',
                    restore: 'Odtwarzanie',
                  } as Record<string, string>
                )[data.job.type || ''] || 'Brak operacji'}
              </strong>
            </div>
            <div>
              <span>Wynik</span>
              <strong>
                {data.job.status === 'passed'
                  ? 'Zakończono pomyślnie'
                  : data.job.status === 'failed'
                    ? 'Niepowodzenie'
                    : labels[data.job.status || ''] || data.job.status || 'Brak danych'}
              </strong>
            </div>
            <div>
              <span>Autor</span>
              <strong>{displayText(data.job.actor?.name || 'Brak danych')}</strong>
            </div>
            <div>
              <span>Zakończono</span>
              <strong>{date(data.job.finishedAt)}</strong>
            </div>
          </div>
          {data.job.message && <p className="warning-banner">{displayText(data.job.message)}</p>}
          <h3>Historia operacji</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Rodzaj i autor</th>
                  <th>Wynik</th>
                </tr>
              </thead>
              <tbody>
                {data.history.items.map((item) => (
                  <tr key={item.id}>
                    <td>{date(item.finishedAt)}</td>
                    <td>
                      {
                        (
                          {
                            create: 'Kopia',
                            validate: 'Walidacja',
                            restore: 'Odtwarzanie',
                          } as Record<string, string>
                        )[item.type || '']
                      }
                      <small>{displayText(item.actor?.name || 'Harmonogram')}</small>
                    </td>
                    <td>
                      {item.status === 'passed'
                        ? 'Zakończono pomyślnie'
                        : item.status === 'failed'
                          ? 'Niepowodzenie'
                          : labels[item.status || ''] || item.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Gdy aplikacja nie działa</h3>
          <p>
            Z konsoli serwera uruchamiam agenta w trybie awaryjnym. Nie potrzebuję działającego
            backendu ani logowania do panelu.
          </p>
          <pre className="backup-console">
            docker compose run --rm --no-deps backup-agent python tools/backups/recovery.py --help
          </pre>
          <p className="muted">
            Instrukcję, wybór archiwum, wymagane potwierdzenie i cofnięcie ostatniego odtwarzania
            opisuję w docs/backups.md. Stan sprzed odtworzenia zachowuję w osobnej bazie, wolumenie
            i kopii bezpieczeństwa.
          </p>
        </>
      )}
      {action && (
        <div className="backup-confirm-overlay">
          <form
            className="panel backup-confirm"
            onSubmit={submit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-confirm-title"
          >
            <h3 id="backup-confirm-title">
              {
                (
                  {
                    restore: 'Potwierdź odtwarzanie danych',
                    create: 'Potwierdź utworzenie kopii',
                    validate: 'Potwierdź walidację',
                    settings: 'Ustawienia harmonogramu',
                    defer: 'Odroczenie o 24 godziny',
                  } as Record<string, string>
                )[action]
              }
            </h3>
            <p>
              {action === 'restore'
                ? 'Odtworzę bazę i załączniki do wybranego momentu. Najpierw sprawdzę archiwum i zabezpieczę obecny stan. Użytkownicy zostaną wylogowani.'
                : action === 'create'
                  ? 'Na czas tworzenia spójnej kopii wyloguję użytkowników i wstrzymam dostęp do aplikacji.'
                  : action === 'validate'
                    ? 'Odtworzę kopię w izolacji. Bieżące dane pozostaną dostępne.'
                    : 'Zmiana dotyczy planowanych operacji technicznych.'}
            </p>
            <fieldset disabled={pending}>
              {action === 'settings' && (
                <div className="form-grid">
                  <label className="checkbox-label">
                    <input type="checkbox" name="enabled" defaultChecked={data.settings.enabled} />
                    Kopie automatyczne
                  </label>
                  <label>
                    Godzina
                    <input type="time" name="time" defaultValue={data.settings.time} required />
                  </label>
                  <label>
                    Przerwa w minutach
                    <input
                      name="windowMinutes"
                      type="number"
                      min="60"
                      max="240"
                      defaultValue={data.settings.windowMinutes}
                      required
                    />
                  </label>
                  <label>
                    Zachowywane kopie
                    <input
                      name="keepCount"
                      type="number"
                      min="2"
                      max="365"
                      defaultValue={data.settings.keepCount}
                      required
                    />
                  </label>
                </div>
              )}
              {action === 'restore' && (
                <label>
                  Przepisz: <code>ODTWORZ {selection?.id}</code>
                  <input name="confirmation" autoComplete="off" required />
                </label>
              )}
              <label>
                Twoje aktualne hasło
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  autoFocus
                />
              </label>
              <label className="checkbox-label">
                <input type="checkbox" required />
                Rozumiem zakres operacji i potwierdzam jej wykonanie.
              </label>
              <div className="actions backup-actions">
                <button className="secondary-button" type="button" onClick={() => setAction('')}>
                  Anuluj
                </button>
                <button className="primary-button">
                  {pending ? 'Wysyłanie...' : 'Potwierdź operację'}
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      )}
    </section>
  );
}
