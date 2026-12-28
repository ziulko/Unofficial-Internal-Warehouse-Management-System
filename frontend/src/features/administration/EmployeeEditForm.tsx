import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
import type { Options, Profile } from './employees';

export type EditMode = 'personal' | 'department' | 'contract' | 'rate' | 'employment';
export const namePattern = String.raw`\p{L}[\p{L}\p{M}]*(?:[ '\u2019\-]\p{L}[\p{L}\p{M}]*)*`;
/**
 * Wyznaczam bieżący dzień w strefie Europe/Warsaw.
 * Nie przyjmuję argumentów.
 * @returns dzisiejsza data YYYY-MM-DD
 */
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
/**
 * Buduję widok danych pracownika i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola profile, mode, contractId, periodId, onSaved, onCancel.
 * @returns elementy React składające się na opisany widok
 */
export function EmployeeEditForm({
  profile,
  mode,
  contractId,
  periodId,
  onSaved,
  onCancel,
}: {
  profile: Profile;
  mode: EditMode;
  contractId?: number;
  periodId?: number;
  onSaved: (profile: Profile) => void;
  onCancel: () => void;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const contract = profile.contracts.find((item) => item.id === contractId);
  const period = profile.employmentPeriods.find((item) => item.id === periodId);
  const assignment = profile.assignments.find((item) => !item.validTo);
  const [departmentId, setDepartmentId] = useState(String(assignment?.departmentId || ''));
  const [positionId, setPositionId] = useState(String(assignment?.positionId || ''));
  const rate = contract?.rates[0];
  const needsOptions = mode === 'department' || mode === 'contract';
  useEffect(() => {
    let active = true;
    if (needsOptions) {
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
    }
    return () => {
      active = false;
    };
  }, [needsOptions]);
  /**
   * Obsługuję zatwierdzenie formularza danych pracownika.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    /**
     * Odczytuję wskazane pole FormData i usuwam białe znaki na jego początku i końcu.
     * @param name nazwa elementu
     * @returns tekst pola albo pusty tekst, jeśli pola nie podano
     */
    const text = (name: string) => String(data.get(name) || '').trim();
    /**
     * Zamieniam niepusty tekst pola formularza na liczbę przez Number.
     * @param name nazwa elementu
     * @returns liczba, null dla pustego pola albo NaN, jeśli tekstu nie da się przeliczyć
     */
    const number = (name: string) => (text(name) ? Number(text(name)) : null);
    let path = `/employees/${profile.employee.id}`;
    let body: Record<string, unknown> = { expectedVersion: profile.employee.version };
    if (mode === 'personal') {
      path += '/personal';
      body = {
        ...body,
        firstName: text('firstName'),
        lastName: text('lastName'),
        email: text('email') || null,
        hiredOn: profile.employee.hiredOn,
        leftOn: profile.employee.leftOn,
      };
    }
    if (mode === 'employment') {
      path += periodId ? `/employment-periods/${periodId}` : '/employment-periods';
      body = { ...body, validFrom: text('validFrom'), validTo: text('validTo') || null };
    }
    if (mode === 'department') {
      path += '/department';
      body = {
        ...body,
        departmentId: Number(departmentId),
        positionId: positionId ? Number(positionId) : null,
        effectiveFrom: text('effectiveFrom'),
      };
    }
    if (mode === 'contract') {
      path += contractId ? `/contracts/${contractId}` : '/contracts';
      body = {
        ...body,
        contractTypeId: number('contractTypeId'),
        contractNumber: text('contractNumber'),
        validFrom: text('validFrom'),
        validTo: text('validTo') || null,
        weeklyHours: number('weeklyHours'),
        previousContractId: contractId ? null : number('previousContractId'),
      };
    }
    if (mode === 'rate') {
      path += `/contracts/${contractId}/rates`;
      body = {
        ...body,
        amount: number('amount'),
        currency: text('currency'),
        rateBasis: text('rateBasis'),
        amountBasis: text('amountBasis'),
        effectiveFrom: text('effectiveFrom'),
        validTo: text('validTo') || null,
      };
    }
    setPending(true);
    setError('');
    try {
      onSaved(await mutate<Profile>(path, body));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać zmian.');
    } finally {
      setPending(false);
    }
  }
  const title =
    mode === 'personal'
      ? 'Edytuj dane pracownika'
      : mode === 'employment'
        ? period
          ? 'Edytuj okres zatrudnienia'
          : 'Powrót do firmy - nowy okres'
        : mode === 'department'
          ? 'Awans / zmiana stanowiska lub działu'
          : mode === 'rate'
            ? 'Zmień stawkę wynagrodzenia'
            : contract
              ? 'Edytuj umowę'
              : 'Dodaj kolejną umowę';
  return (
    <section className="panel edit-panel">
      <h2>{displayText(title)}</h2>
      <p className="muted">
        Zmiany zostaną zapisane wraz z autorem i datą. Jeśli ktoś zmieni dane w międzyczasie, otwórz
        profil ponownie.
      </p>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      <form key={needsOptions ? (options ? 'ready' : 'loading') : 'static'} onSubmit={submit}>
        <fieldset disabled={pending || (needsOptions && !options)}>
          <div className="form-grid">
            {mode === 'personal' && (
              <>
                <label>
                  Imię *
                  <input
                    name="firstName"
                    required
                    maxLength={100}
                    pattern={namePattern}
                    title="Litery, spacje, łączniki i apostrofy, bez cyfr"
                    defaultValue={profile.employee.firstName}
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
                    defaultValue={profile.employee.lastName}
                  />
                </label>
                <label>
                  E-mail
                  <input
                    name="email"
                    type="email"
                    maxLength={254}
                    defaultValue={profile.employee.email || ''}
                  />
                  <small>Adres musi być unikalny. Wielkość liter nie rozróżnia pracowników.</small>
                </label>
              </>
            )}
            {mode === 'employment' && (
              <>
                <label>
                  Początek okresu *
                  <input
                    name="validFrom"
                    type="date"
                    required
                    defaultValue={period?.validFrom || today()}
                  />
                </label>
                <label>
                  Koniec okresu
                  <input name="validTo" type="date" defaultValue={period?.validTo || ''} />
                </label>
                <p className="muted">
                  Zakończ poprzedni okres, zanim zapiszesz powrót. Przerwa pozostaje widoczna w
                  profilu. Skrócenie okresu zamknie odpowiednie umowy, stawki i przypisania,
                  zachowując historię.
                </p>
              </>
            )}
            {mode === 'department' && (
              <>
                <label>
                  Nowy dział *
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
                    {options?.departments.map((item) => (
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
                    onChange={(event) => setPositionId(event.target.value)}
                  >
                    <option value="">Nieokreślone</option>
                    {options?.positions
                      .filter((item) => String(item.departmentId) === departmentId)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {displayText(item.name)}
                        </option>
                      ))}
                    {positionId &&
                      !options?.positions.some(
                        (item) =>
                          String(item.id) === positionId &&
                          String(item.departmentId) === departmentId,
                      ) && (
                        <option value={positionId} disabled>
                          Dotychczasowe (niedostępne w nowych przypisaniach):{' '}
                          {displayText(assignment?.positionTitle)}
                        </option>
                      )}
                  </select>
                  <small>Wybierz stanowisko ze słownika działu.</small>
                </label>
                <label>
                  Obowiązuje od *
                  <input name="effectiveFrom" type="date" required defaultValue={today()} />
                </label>
                <p className="muted">
                  Poprzedni główny dział zakończy się dzień wcześniej. Ta sama data początku oznacza
                  korektę zapisaną w historii.
                </p>
              </>
            )}
            {mode === 'contract' && (
              <>
                <label>
                  Rodzaj umowy *
                  <select
                    name="contractTypeId"
                    required
                    defaultValue={
                      options?.contractTypes.some((item) => item.id === contract?.contractTypeId)
                        ? contract?.contractTypeId
                        : ''
                    }
                  >
                    <option value="" disabled>
                      Wybierz rodzaj
                    </option>
                    {options?.contractTypes.map((item) => (
                      <option key={item.id} value={item.id}>
                        {displayText(item.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Numer umowy *
                  <input
                    name="contractNumber"
                    required
                    maxLength={80}
                    defaultValue={contract?.number || ''}
                  />
                </label>
                <label>
                  Obowiązuje od *
                  <input
                    name="validFrom"
                    type="date"
                    required
                    defaultValue={contract?.validFrom || today()}
                  />
                </label>
                <label>
                  Obowiązuje do
                  <input name="validTo" type="date" defaultValue={contract?.validTo || ''} />
                </label>
                <label>
                  Godziny tygodniowo
                  <input
                    name="weeklyHours"
                    type="number"
                    min="0.01"
                    max="168"
                    step="0.01"
                    defaultValue={contract?.weeklyHours ?? ''}
                  />
                </label>
                {!contract && (
                  <label>
                    Poprzednia umowa do zakończenia
                    <select name="previousContractId" defaultValue={profile.contracts[0]?.id || ''}>
                      <option value="">Nie kończ innej umowy</option>
                      {profile.contracts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.number}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p className="muted">
                  Okresy umów nie mogą się nakładać. Nowa umowa zachowuje poprzednią w historii.
                  Zamknięcie jej stawek wymaga uprawnienia do wynagrodzeń.
                </p>
              </>
            )}
            {mode === 'rate' && (
              <>
                <label>
                  Kwota *
                  <input
                    name="amount"
                    type="number"
                    min="0"
                    step="0.0001"
                    required
                    defaultValue={rate?.amount ?? ''}
                  />
                </label>
                <label>
                  Waluta *
                  <input
                    name="currency"
                    pattern="[A-Z]{3}"
                    maxLength={3}
                    required
                    defaultValue={rate?.currency || 'PLN'}
                  />
                </label>
                <label>
                  Okres stawki
                  <select name="rateBasis" defaultValue={rate?.rateBasis || 'HOUR'}>
                    <option value="HOUR">Za godzinę</option>
                    <option value="MONTH">Za miesiąc</option>
                  </select>
                </label>
                <label>
                  Rodzaj kwoty
                  <select name="amountBasis" defaultValue={rate?.amountBasis || 'GROSS'}>
                    <option value="GROSS">Brutto</option>
                    <option value="NET">Netto</option>
                    <option value="INVOICE">Kwota fakturowana</option>
                  </select>
                </label>
                <label>
                  Obowiązuje od *
                  <input name="effectiveFrom" type="date" required defaultValue={today()} />
                </label>
                <label>
                  Obowiązuje do
                  <input name="validTo" type="date" defaultValue={contract?.validTo || ''} />
                </label>
                <p className="muted">
                  Późniejsza data utworzy nowy okres stawki. Data początku ostatniej stawki oznacza
                  jej korektę z zachowaniem poprzednich wartości w historii.
                </p>
              </>
            )}
          </div>
        </fieldset>
        <div className="actions">
          <button type="button" className="secondary-button" disabled={pending} onClick={onCancel}>
            Anuluj
          </button>
          <button className="primary-button" disabled={pending || (needsOptions && !options)}>
            {pending ? 'Zapisywanie…' : 'Zapisz zmiany'}
          </button>
        </div>
      </form>
    </section>
  );
}
