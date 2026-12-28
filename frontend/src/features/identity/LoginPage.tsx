import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { login, type SessionUser } from './auth';

/**
 * Buduję widok formularza logowania i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola onLogin.
 * @returns elementy React składające się na opisany widok
 */
export function LoginPage({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [maintenance, setMaintenance] = useState<{
    active: boolean;
    adminAllowed: boolean;
    endsAt?: string;
  }>({ active: false, adminAllowed: false });
  useEffect(() => {
    /**
     * Pobieram stan przerwy technicznej bez cache i aktualizuję komunikat logowania; błędy odpytywania pomijam.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończony po aktualizacji stanu lub obsłużeniu błędu pobierania
     */
    const poll = () =>
      fetch('/api/v1/system/maintenance', { cache: 'no-store' })
        .then((r) => r.json())
        .then(setMaintenance)
        .catch(() => {});
    void poll();
    const id = setInterval(() => void poll(), 5000);
    return () => clearInterval(id);
  }, []);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  /**
   * Obsługuję zatwierdzenie formularza formularza logowania.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setPending(true);
    setError('');
    try {
      onLogin(await login(String(fields.get('username')), String(fields.get('password'))));
      form.reset();
      setShowPassword(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Logowanie nie powiodło się.');
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="login-shell">
      <section className="login-intro">
        <a className="brand" href="/">
          UI<span>WMS</span>
        </a>
        <p className="eyebrow">TWOJA PRZESTRZEŃ PRACY</p>
        <h1>
          Dobry porządek.
          <br />
          Sprawny zespół.
        </h1>
        <p>Magazyn, komunikacja i ludzie - w jednym miejscu.</p>
      </section>
      <section className="login-card">
        <p className="eyebrow">WITAJ PONOWNIE</p>
        <h2>Zaloguj się</h2>
        <p>Użyj swojego konta firmowego.</p>
        {maintenance.active && (
          <div className="warning-banner" role="status">
            <strong>Trwa przerwa techniczna</strong>
            <p>
              {maintenance.adminAllowed
                ? 'Logowanie jest dostępne tylko dla właściciela i administratorów z uprawnieniem dostępu technicznego.'
                : 'Tworzę kopię lub odtwarzam dane. Logowanie jest chwilowo wyłączone.'}
            </p>
            {maintenance.endsAt && (
              <small>
                Planowane zakończenie: {new Date(maintenance.endsAt).toLocaleString('pl-PL')}. W
                razie błędu przerwa może potrwać dłużej.
              </small>
            )}
          </div>
        )}
        <form onSubmit={submit} className="form-grid single">
          <label>
            Login
            <input
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={100}
              autoFocus
            />
          </label>
          <div className="password-field">
            <label htmlFor="login-password">Hasło</label>
            <div className="password-input">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="password-toggle"
                aria-controls="login-password"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
              </button>
            </div>
          </div>
          {error && (
            <p role="alert" className="form-error">
              {displayText(error)}
            </p>
          )}
          <button
            className="primary-button"
            disabled={pending || (maintenance.active && !maintenance.adminAllowed)}
          >
            {pending ? 'Logowanie…' : 'Zaloguj się'}
          </button>
        </form>
      </section>
    </main>
  );
}
