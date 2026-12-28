import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
import { PasswordField } from '@/components/ui/PasswordField';
import { AccountHistory, type AccountEvent } from './AccountHistory';
import type { SessionUser } from './auth';

interface Account {
  id: number;
  username: string;
  role: string;
  mustChangePassword: boolean;
  canResetPassword: boolean;
  canManagePermissions: boolean;
  deniedPermissions: string[];
  historyVisible: boolean;
  history: AccountEvent[];
}
interface Created {
  username: string;
  oneTimePassword: string | null;
}
const permissionLabels = [
  ['compensation.read', 'Podgląd wynagrodzeń'],
  ['compensation.manage', 'Nadawanie stawek'],
  ['credentials.reset', 'Resetowanie haseł innych osób'],
  ['accounts.create', 'Tworzenie kont'],
  ['access.manage', 'Zarządzanie dostępem'],
] as const;

/**
 * Pokazuję jednorazowe dane nowego konta do skopiowania przez osobę tworzącą pracownika.
 * Dane wejściowe: pola value.
 * @returns elementy React składające się na opisany widok
 */
export function OneTimeCredentials({ value }: { value: Created }) {
  const [visible, setVisible] = useState(true);
  if (!visible) {
    return null;
  }
  return (
    <div className="credential-notice" role="status">
      <strong>Dane dostępu - przekaż je pracownikowi bezpiecznym kanałem</strong>
      <p>
        Login: <code>{displayText(value.username)}</code>
      </p>
      {value.oneTimePassword && (
        <p>
          Hasło początkowe:{' '}
          <code className="one-time-secret">{displayText(value.oneTimePassword)}</code>
        </p>
      )}
      <p>
        Hasło wygenerowane jest pokazywane tylko teraz. Przy pierwszym logowaniu pracownik musi
        ustawić własne.
      </p>
      <button type="button" className="secondary-button" onClick={() => setVisible(false)}>
        Ukryj dane
      </button>
    </div>
  );
}
/**
 * Buduję widok konta pracownika i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola employeeId, user.
 * @returns elementy React składające się na opisany widok
 */
export function AccountPanel({ employeeId, user }: { employeeId: number; user: SessionUser }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [secret, setSecret] = useState<Created | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoaded(false);
    api<Account | { exists: false }>(`/employees/${employeeId}/account`)
      .then((result) => {
        if (active) {
          setAccount('id' in result ? result : null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [employeeId, revision]);
  /**
   * Obsługuję wybraną akcję dla konta pracownika.
   * @param event zdarzenie aplikacji lub interfejsu
   * @param kind rodzaj operacji lub zasobu
   * @returns Promise zakończenia operacji
   */
  async function action(event: FormEvent<HTMLFormElement>, kind: 'create' | 'reset' | 'access') {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError('');
    setNotice('');
    setSecret(null);
    try {
      const path = `/employees/${employeeId}/account`;
      if (kind === 'create') {
        const result = await mutate<Created>(path, {
          username: String(data.get('username')).trim(),
          password: data.get('password') || null,
          role: data.get('role') || 'EMPLOYEE',
        });
        setSecret(result);
      } else if (kind === 'reset') {
        const result = await mutate<{ oneTimePassword: string | null }>(path + '/reset-password', {
          newPassword: data.get('newPassword') || null,
        });
        setSecret({ username: account!.username, oneTimePassword: result.oneTimePassword });
        setNotice('Nadano nowe hasło i wylogowano dotychczasowe sesje.');
      } else {
        const deniedPermissions = permissionLabels
          .filter(([code]) => !data.has(code))
          .map(([code]) => code);
        await mutate<void>(path + '/access', { role: data.get('role'), deniedPermissions });
        setNotice('Zapisano uprawnienia. Użytkownik musi zalogować się ponownie.');
      }
      form.reset();
      setRevision((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wykonać operacji.');
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel">
      <h2>Konto aplikacji</h2>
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
      {secret && <OneTimeCredentials key={revision} value={secret} />}
      {!loaded ? (
        <p role="status">Ładowanie konta…</p>
      ) : !account ? (
        <>
          <p className="muted">Ten pracownik nie ma jeszcze konta logowania.</p>
          {user.canCreateAccounts && user.canViewEmployees && (
            <form className="form-grid" onSubmit={(event) => action(event, 'create')}>
              <label>
                Login
                <input
                  name="username"
                  required
                  minLength={3}
                  maxLength={100}
                  pattern="[A-Za-z0-9._\-]+"
                  autoComplete="off"
                />
              </label>
              <PasswordField name="password" label="Hasło (puste = wygeneruj)" minLength={12} />
              {user.canManageAccess && (
                <label>
                  Rola
                  <select name="role">
                    <option value="EMPLOYEE">Pracownik</option>
                    <option value="ADMIN">Administrator</option>
                  </select>
                </label>
              )}
              <button className="primary-button" disabled={pending}>
                Utwórz konto
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <dl className="details-grid">
            <div>
              <dt>Login</dt>
              <dd>{account.username}</dd>
            </div>
            <div>
              <dt>Rola techniczna</dt>
              <dd>
                {account.role === 'OWNER'
                  ? 'Właściciel'
                  : account.role === 'ADMIN'
                    ? 'Administrator'
                    : 'Pracownik'}
              </dd>
            </div>
            <div>
              <dt>Hasło</dt>
              <dd>
                {account.mustChangePassword
                  ? 'Wymagana zmiana po zalogowaniu'
                  : 'Własne hasło użytkownika'}
              </dd>
            </div>
          </dl>
          {account.canResetPassword && (
            <details className="account-section">
              <summary>Nadaj nowe hasło</summary>
              <p className="muted">
                Obecnego hasła nie można odczytać. Reset wyloguje wszystkie sesje i wymusi zmianę
                hasła przy kolejnym logowaniu.
              </p>
              <form className="form-grid" onSubmit={(event) => action(event, 'reset')}>
                <PasswordField
                  name="newPassword"
                  label="Nowe hasło (puste = wygeneruj)"
                  minLength={12}
                />
                <button className="primary-button" disabled={pending}>
                  Nadaj nowe hasło
                </button>
              </form>
            </details>
          )}
          {account.canManagePermissions && (
            <details className="account-section">
              <summary>Rola techniczna i ograniczenia dostępu</summary>
              <p className="muted">
                Odznaczenie nakłada indywidualny zakaz. Zaznaczenie usuwa zakaz; dostęp nadal wymaga
                odpowiedniej roli. Zarządzanie dostępem wymaga również pozostałych pełnych uprawnień
                administratora.
              </p>
              <form key={revision} onSubmit={(event) => action(event, 'access')}>
                <label className="role-label">
                  Rola
                  <select
                    name="role"
                    defaultValue={account.role === 'ADMIN' ? 'ADMIN' : 'EMPLOYEE'}
                  >
                    <option value="EMPLOYEE">Pracownik</option>
                    {user.role === 'OWNER' && <option value="ADMIN">Administrator</option>}
                  </select>
                </label>
                <div className="permission-list">
                  {permissionLabels.map(([code, label]) => (
                    <label key={code}>
                      <input
                        type="checkbox"
                        name={code}
                        defaultChecked={!account.deniedPermissions.includes(code)}
                      />
                      {displayText(label)}
                    </label>
                  ))}
                </div>
                <button className="primary-button" disabled={pending}>
                  Zapisz dostęp
                </button>
              </form>
            </details>
          )}
          {account.historyVisible ? (
            <AccountHistory events={account.history} />
          ) : (
            <p className="muted">Brak uprawnienia do historii zmian tego konta.</p>
          )}
        </>
      )}
    </section>
  );
}
