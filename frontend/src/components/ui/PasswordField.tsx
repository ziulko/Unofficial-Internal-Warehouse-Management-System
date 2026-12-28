import { displayText } from '@/lib/displayText';
import { useId, useState } from 'react';

/**
 * Buduję pole hasła z możliwością przełączenia widoczności wpisanego tekstu.
 * Dane wejściowe: pola label, name, required, autoComplete, password, minLength.
 * @returns elementy React składające się na opisany widok
 */
export function PasswordField({
  label,
  name,
  required = false,
  autoComplete = 'new-password',
  minLength,
}: {
  label: string;
  name: string;
  required?: boolean;
  autoComplete?: string;
  minLength?: number;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-field">
      <label htmlFor={id}>{displayText(label)}</label>
      <div className="password-input">
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          maxLength={autoComplete === 'current-password' ? undefined : 72}
        />
        <button
          type="button"
          className="password-toggle"
          aria-controls={id}
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? 'Ukryj hasło' : 'Pokaż hasło'}
        </button>
      </div>
    </div>
  );
}
