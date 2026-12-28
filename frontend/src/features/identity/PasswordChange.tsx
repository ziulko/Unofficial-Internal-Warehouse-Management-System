import { displayText } from '@/lib/displayText';
import { useState, type FormEvent } from 'react';
import { mutate } from '@/lib/api';
import { PasswordField } from '@/components/ui/PasswordField';

/**
 * Buduję widok zmiany hasła i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola required, onChanged.
 * @returns elementy React składające się na opisany widok
 */
export function PasswordChange({
  required = false,
  onChanged,
}: {
  required?: boolean;
  onChanged: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  /**
   * Obsługuję zatwierdzenie formularza zmiany hasła.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (data.get('newPassword') !== data.get('confirmPassword')) {
      setError('Nowe hasło i jego powtórzenie muszą być identyczne.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await mutate<void>('/account/password', {
        currentPassword: data.get('currentPassword'),
        newPassword: data.get('newPassword'),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić hasła.');
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel password-change">
      <p className="eyebrow">BEZPIECZEŃSTWO KONTA</p>
      <h1>{required ? 'Ustaw własne hasło' : 'Zmień hasło'}</h1>
      <p className="muted">
        {required
          ? 'Zmień hasło początkowe, aby rozpocząć pracę.'
          : 'Użyj innego hasła niż obecne.'}{' '}
        Minimum 12 znaków, maksymalnie 72 bajty UTF-8. Po zmianie zalogujesz się ponownie.
      </p>
      <form onSubmit={submit} className="form-grid single">
        <fieldset disabled={pending} className="password-fields">
          <PasswordField
            label="Obecne hasło"
            name="currentPassword"
            autoComplete="current-password"
            required
          />
          <PasswordField label="Nowe hasło" name="newPassword" minLength={12} required />
          <PasswordField
            label="Powtórz nowe hasło"
            name="confirmPassword"
            minLength={12}
            required
          />
        </fieldset>
        {error && (
          <p role="alert" className="form-error">
            {displayText(error)}
          </p>
        )}
        <button className="primary-button" disabled={pending}>
          {pending ? 'Zapisywanie…' : 'Zmień hasło'}
        </button>
      </form>
    </section>
  );
}
