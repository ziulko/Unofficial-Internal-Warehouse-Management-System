import { displayText } from '@/lib/displayText';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { date } from './employees';

interface Change {
  id: number;
  eventId: string;
  action: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  actor: string | null;
  occurredAt: string;
  effectiveOn: string | null;
}
const labels: Record<string, string> = {
  'department.access': 'Zgoda na prawa stanowiska',
  'organization.board': 'Funkcja w zarządzie',
  'organization.head': 'Funkcja szefa działu',
  'group.member': 'Przynależność do grupy',
  'group.leader': 'Prowadzenie grupy',
  firstName: 'Imię',
  lastName: 'Nazwisko',
  email: 'E-mail',
  hiredOn: 'Początek zatrudnienia',
  leftOn: 'Koniec zatrudnienia',
  department: 'Dział',
  positionTitle: 'Stanowisko',
  positionId: 'ID stanowiska',
  'contract.type': 'Rodzaj umowy',
  'contract.number': 'Numer umowy',
  'contract.validFrom': 'Początek umowy',
  'contract.validTo': 'Koniec umowy',
  'contract.weeklyHours': 'Godziny tygodniowo',
  'rate.amount': 'Kwota stawki',
  'rate.currency': 'Waluta',
  'rate.rateBasis': 'Okres stawki',
  'rate.amountBasis': 'Rodzaj kwoty',
  'rate.validFrom': 'Początek stawki',
  'rate.validTo': 'Koniec stawki',
  'rate.previousValidTo': 'Koniec poprzedniej stawki',
  'contract.previousValidTo': 'Koniec poprzedniej umowy',
  'employment.validFrom': 'Początek okresu zatrudnienia',
  'employment.validTo': 'Koniec okresu zatrudnienia',
  'department.validFrom': 'Początek przypisania',
  'department.validTo': 'Koniec przypisania',
};
/**
 * Formatuję wartość wpisu historii: tłumaczę status zatwierdzenia, daty i znane kody organizacyjne lub płacowe.
 * @param field nazwa sprawdzanego pola
 * @param text tekst do przetworzenia
 * @returns tekst do historii zmian; nieznane wartości pozostawiam bez tłumaczenia, a brak wartości opisuję jako Brak danych
 */
function value(field: string, text: string | null) {
  if (!text) {
    return 'Brak danych';
  }
  if (field === 'department.access') {
    return text === 'true' ? 'Zatwierdzone' : text === 'false' ? 'Bez zatwierdzenia' : text;
  }
  if (/From$|To$|On$/.test(field)) {
    return date(text);
  }
  return (
    (
      {
        BOARD_MEMBER: 'Członek zarządu',
        DEPARTMENT_HEAD: 'Szef działu',
        HOUR: 'Za godzinę',
        MONTH: 'Za miesiąc',
        GROSS: 'Brutto',
        NET: 'Netto',
        INVOICE: 'Kwota fakturowana',
      } as Record<string, string>
    )[text] || text
  );
}
/**
 * Buduję widok historii pracownika i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola employeeId, version.
 * @returns elementy React składające się na opisany widok
 */
export function EmployeeChanges({ employeeId, version }: { employeeId: number; version: string }) {
  const [changes, setChanges] = useState<Change[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<Change[]>(`/employees/${employeeId}/changes`)
      .then((result) => {
        if (active) {
          setChanges(result);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [employeeId, version]);
  return (
    <section className="panel">
      <h2>Historia zmian profilu</h2>
      <p className="muted">
        Ostatnie 300 zmian pól, zgodnie z Twoimi uprawnieniami. Historia wynagrodzeń wymaga prawa do
        ich podglądu.
      </p>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      {loading ? (
        <p role="status">Ładowanie historii…</p>
      ) : changes.length === 0 ? (
        <p className="muted">Brak zmian do wyświetlenia.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Kiedy / kto</th>
                <th>Co zmieniono</th>
                <th>Poprzednio</th>
                <th>Po zmianie</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.actor || 'System'}</strong>
                    <small>{new Date(item.occurredAt + 'Z').toLocaleString('pl-PL')}</small>
                    {item.effectiveOn && <small>Obowiązuje: {date(item.effectiveOn)}</small>}
                  </td>
                  <td>
                    {labels[item.field] || item.field}
                    {item.action === 'position.bulk-transfer' && (
                      <small>Zbiorowe przeniesienie · {item.eventId.slice(0, 8)}</small>
                    )}
                    {item.action === 'email.deduplicate' && <small>Porządkowanie duplikatu</small>}
                  </td>
                  <td className="change-value">{displayText(value(item.field, item.oldValue))}</td>
                  <td className="change-value">{displayText(value(item.field, item.newValue))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
