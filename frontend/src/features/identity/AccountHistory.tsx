export interface AccountEvent {
  id: number;
  action: string;
  actor: string | null;
  occurredAt: string;
}
const labels: Record<string, string> = {
  'access.owner.update': 'Właściciel zmienił uprawnienia administratora',
  'admin.bootstrap': 'Utworzono pierwszego administratora',
  'account.create': 'Utworzono konto i nadano hasło początkowe',
  'password.change.self': 'Użytkownik zmienił własne hasło',
  'password.reset.admin': 'Administrator nadał nowe hasło',
  'access.change': 'Zmieniono rolę lub uprawnienia',
};
/**
 * Buduję widok historii konta i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola events.
 * @returns elementy React składające się na opisany widok
 */
export function AccountHistory({ events }: { events: AccountEvent[] }) {
  return (
    <section className="account-history">
      <h3>Historia zmian konta</h3>
      <p className="muted">Ostatnie 100 operacji. Historia nie zawiera haseł.</p>
      {events.length === 0 ? (
        <p className="muted">Brak zapisanych zmian.</p>
      ) : (
        <ol className="timeline">
          {events.map((event) => (
            <li key={event.id}>
              <strong>{labels[event.action] || event.action}</strong>
              <span>{event.actor || 'System'}</span>
              <time>{new Date(event.occurredAt + 'Z').toLocaleString('pl-PL')}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
