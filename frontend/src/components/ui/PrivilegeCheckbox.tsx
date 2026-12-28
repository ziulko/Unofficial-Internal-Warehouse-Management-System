import { displayText } from '@/lib/displayText';
import { useState } from 'react';

/**
 * Buduję pole wyboru uprawnienia z opisem i obsługą stanu niedostępnego.
 * Dane wejściowe: pola name, label, defaultChecked, disabled, hint.
 * @returns elementy React składające się na opisany widok
 */
export function PrivilegeCheckbox({
  name,
  label,
  defaultChecked = false,
  disabled = false,
  hint,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const [checked, setChecked] = useState(defaultChecked);
  return (
    <label
      className={`privilege-choice${checked ? ' is-allowed' : ''}${disabled ? ' is-disabled' : ''}`}
      title={displayText(
        disabled ? 'Nie masz uprawnienia do nadawania tego przywileju.' : undefined,
      )}
    >
      <input
        type="checkbox"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(event) => setChecked(event.target.checked)}
      />
      <span className="privilege-name">
        {displayText(label)}
        {hint && <small>{hint}</small>}
      </span>
      <span className="privilege-state" aria-hidden="true">
        {checked ? 'Tak' : 'Nie'}
      </span>
    </label>
  );
}
