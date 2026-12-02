import { useState, type FormEvent } from 'react';
import { login, type SessionUser } from './auth';

export function LoginPage({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setPending(true); setError('');
    try { onLogin(await login(String(fields.get('username')), String(fields.get('password')))); form.reset(); setShowPassword(false); }
    catch (err) { setError(err instanceof Error ? err.message : 'Logowanie nie powiodło się.'); }
    finally { setPending(false); }
  }
  return <main className="login-shell"><section className="login-intro"><a className="brand" href="/">UI<span>WMS</span></a><p className="eyebrow">TWOJA PRZESTRZEŃ PRACY</p><h1>Dobry porządek.<br />Sprawny zespół.</h1><p>Magazyn, komunikacja i ludzie — w jednym miejscu.</p></section><section className="login-card"><p className="eyebrow">WITAJ PONOWNIE</p><h2>Zaloguj się</h2><p>Użyj swojego konta firmowego.</p><form onSubmit={submit} className="form-grid single"><label>Login<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={100} autoFocus /></label><div className="password-field"><label htmlFor="login-password">Hasło</label><div className="password-input"><input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required /><button type="button" className="password-toggle" aria-controls="login-password" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}</button></div></div>{error && <p role="alert" className="form-error">{error}</p>}<button className="primary-button" disabled={pending}>{pending ? 'Logowanie…' : 'Zaloguj się'}</button></form></section></main>;
}
