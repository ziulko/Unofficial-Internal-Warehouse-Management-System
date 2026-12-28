import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
import type { Options, Profile } from './employees';
import { PasswordField } from '@/components/ui/PasswordField';
import { namePattern } from './EmployeeEditForm';

/**
 * Buduję widok nowego pracownika i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola canManageCompensation, canCreateAccounts, canManageAccess, onSaved, onCancel.
 * @returns elementy React składające się na opisany widok
 */
export function EmployeeForm({
  canManageCompensation,
  canCreateAccounts,
  canManageAccess,
  onSaved,
  onCancel,
}: {
  canManageCompensation: boolean;
  canCreateAccounts: boolean;
  canManageAccess: boolean;
  onSaved: (profile: Profile) => void;
  onCancel: () => void;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [createAccount, setCreateAccount] = useState(false);
  const [departmentId, setDepartmentId] = useState('');
  const [positionId, setPositionId] = useState('');
  useEffect(() => {
    let active = true;
    api<Options>('/employees/options')
      .then((value) => {
        if (active) {
          setOptions(value);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  /**
   * Obsługuję zatwierdzenie formularza nowego pracownika.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    /**
     * Odczytuję pole nowego pracownika z FormData i obcinam zewnętrzne białe znaki.
     * @param key klucz lub identyfikator wskazanego elementu
     * @returns tekst pola albo pusty tekst przy braku wartości
     */
    const value = (key: string) => String(data.get(key) || '').trim();
    /**
     * Odczytuję opcjonalne pole formularza i zamieniam niepusty tekst na liczbę.
     * @param key klucz lub identyfikator wskazanego elementu
     * @returns liczba, null dla pustego pola albo NaN dla tekstu niebędącego liczbą
     */
    const optionalNumber = (key: string) => (value(key) ? Number(value(key)) : null);
    setError('');
    setPending(true);
    try {
      const result = await mutate<Profile>('/employees', {
        firstName: value('firstName'),
        lastName: value('lastName'),
        email: value('email') || null,
        hiredOn: value('hiredOn'),
        departmentId: Number(departmentId),
        positionId: positionId ? Number(positionId) : null,
        contractTypeId: Number(value('contractTypeId')),
        contractNumber: value('contractNumber'),
        validFrom: value('validFrom'),
        validTo: value('validTo') || null,
        weeklyHours: optionalNumber('weeklyHours'),
        rateAmount: canManageCompensation ? optionalNumber('rateAmount') : null,
        rateCurrency: canManageCompensation ? value('rateCurrency') : null,
        rateBasis: canManageCompensation ? value('rateBasis') : null,
        amountBasis: canManageCompensation ? value('amountBasis') : null,
        account: createAccount
          ? {
              username: value('username'),
              password: data.get('password') || null,
              role: value('accountRole') || 'EMPLOYEE',
            }
          : null,
      });
      onSaved(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać pracownika.');
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel">
      <h2>Nowy pracownik</h2>
      <p className="muted">Dane zatrudnienia, umowa i opcjonalne konto logowania.</p>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      {!options ? (
        <p role="status">
          {displayText(
            error
              ? 'Nie udało się pobrać słowników. Wróć i spróbuj ponownie.'
              : 'Ładowanie formularza…',
          )}
        </p>
      ) : (
        <form onSubmit={submit}>
          <p className="muted">
            Nowe przypisanie stanowiska wymaga zatwierdzenia praw przez szefa działu w „Mój dział →
            Uprawnienia”. Samo utworzenie konta nie nadaje praw operacyjnych.
          </p>
          <fieldset disabled={pending}>
            <legend>Dane pracownika</legend>
            <div className="form-grid">
              <label>
                Imię *
                <input
                  name="firstName"
                  required
                  maxLength={100}
                  pattern={namePattern}
                  title="Litery, spacje, łączniki i apostrofy, bez cyfr"
                />
              </label>
              <label>
                Nazwisko *
                <input
                  name="lastName"
                  required
                  maxLength={100}
                  pattern={namePattern}
                  title="Litery, spacje, łączniki i apostrofy, bez cyfr"
                />
              </label>
              <label>
                E-mail
                <input name="email" type="email" maxLength={254} />
                <small>Adres musi być unikalny dla pracownika.</small>
              </label>
              <label>
                Data zatrudnienia *<input name="hiredOn" type="date" required />
              </label>
              <label>
                Dział *
                <select
                  name="departmentId"
                  required
                  value={departmentId}
                  onChange={(event) => {
                    setDepartmentId(event.target.value);
                    setPositionId('');
                  }}
                >
                  <option value="" disabled>
                    Wybierz dział
                  </option>
                  {options.departments.map((item) => (
                    <option key={item.id} value={item.id}>
                      {displayText(item.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Stanowisko
                <select
                  name="positionId"
                  value={positionId}
                  disabled={!departmentId}
                  onChange={(event) => setPositionId(event.target.value)}
                >
                  <option value="">Nieokreślone</option>
                  {options.positions
                    .filter((item) => String(item.departmentId) === departmentId)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {displayText(item.name)}
                      </option>
                    ))}
                </select>
                <small>Stanowiska dodaje się w zakładce Mój dział.</small>
              </label>
            </div>
          </fieldset>
          <fieldset disabled={pending}>
            <legend>Umowa</legend>
            <div className="form-grid">
              <label>
                Rodzaj umowy *
                <select name="contractTypeId" required defaultValue="">
                  <option value="" disabled>
                    Wybierz rodzaj
                  </option>
                  {options.contractTypes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {displayText(item.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Numer umowy *<input name="contractNumber" required maxLength={80} />
              </label>
              <label>
                Obowiązuje od *<input name="validFrom" type="date" required />
              </label>
              <label>
                Obowiązuje do
                <input name="validTo" type="date" />
              </label>
              <label>
                Godziny tygodniowo
                <input name="weeklyHours" type="number" min="0.01" max="168" step="0.01" />
              </label>
            </div>
          </fieldset>
          {canManageCompensation && (
            <fieldset disabled={pending}>
              <legend>Wynagrodzenie</legend>
              <p className="muted">Stawka jest opcjonalna i obowiązuje od początku umowy.</p>
              <div className="form-grid">
                <label>
                  Kwota stawki
                  <input
                    name="rateAmount"
                    type="number"
                    min="0"
                    max="999999999999999"
                    step="0.0001"
                  />
                </label>
                <label>
                  Waluta
                  <input
                    name="rateCurrency"
                    defaultValue="PLN"
                    required
                    pattern="[A-Z]{3}"
                    maxLength={3}
                  />
                </label>
                <label>
                  Okres stawki
                  <select name="rateBasis">
                    <option value="HOUR">Za godzinę</option>
                    <option value="MONTH">Za miesiąc</option>
                  </select>
                </label>
                <label>
                  Rodzaj kwoty
                  <select name="amountBasis">
                    <option value="GROSS">Brutto</option>
                    <option value="NET">Netto</option>
                    <option value="INVOICE">Kwota fakturowana</option>
                  </select>
                </label>
              </div>
            </fieldset>
          )}
          {canCreateAccounts && (
            <fieldset disabled={pending}>
              <legend>Konto logowania</legend>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={createAccount}
                  onChange={(event) => setCreateAccount(event.target.checked)}
                />
                Utwórz konto pracownika
              </label>
              {createAccount && (
                <>
                  <p className="muted">
                    Pozostaw hasło puste, aby wygenerować je automatycznie. Dane pokażemy
                    jednorazowo po zapisie; użytkownik zmieni hasło przy pierwszym logowaniu.
                  </p>
                  <div className="form-grid">
                    <label>
                      Login *
                      <input
                        name="username"
                        required
                        minLength={3}
                        maxLength={100}
                        pattern="[A-Za-z0-9._\-]+"
                        autoComplete="off"
                      />
                    </label>
                    <PasswordField
                      name="password"
                      label="Hasło początkowe (opcjonalne)"
                      minLength={12}
                    />
                    {canManageAccess && (
                      <label>
                        Rola konta
                        <select name="accountRole">
                          <option value="EMPLOYEE">Pracownik</option>
                          <option value="ADMIN">Administrator</option>
                        </select>
                      </label>
                    )}
                  </div>
                </>
              )}
            </fieldset>
          )}
          <div className="actions">
            <button
              type="button"
              className="secondary-button"
              onClick={onCancel}
              disabled={pending}
            >
              Anuluj
            </button>
            <button className="primary-button" disabled={pending}>
              {pending ? 'Zapisywanie…' : 'Dodaj pracownika'}
            </button>
          </div>
        </form>
      )}
      {!options && (
        <button className="secondary-button" onClick={onCancel}>
          Wróć do listy
        </button>
      )}
    </section>
  );
}
