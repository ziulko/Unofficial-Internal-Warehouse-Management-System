import { displayText } from '@/lib/displayText';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { organizationLabels } from './OrganizationPage';
interface Info {
  level: string;
  departments: { id: number; name: string; heads: string | null; supervisor: string | null }[];
  groups: {
    id: number;
    name: string;
    type: string;
    departmentId: number;
    isLeader: boolean | number;
    leader: string;
  }[];
}
/**
 * Buduję widok organizacji firmy i grup i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola employeeId.
 * @returns elementy React składające się na opisany widok
 */
export function EmployeeOrganization({ employeeId }: { employeeId: number }) {
  const [info, setInfo] = useState<Info | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<Info>('/organization/employees/' + employeeId)
      .then((d) => {
        if (active) {
          setInfo(d);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [employeeId]);
  return (
    <section className="panel">
      <h2>Funkcja w firmie i grupy</h2>
      {error && (
        <p className="form-error" role="alert">
          {displayText(error)}
        </p>
      )}
      {!info && !error ? (
        <p>Ładowanie organizacji…</p>
      ) : (
        info && (
          <>
            <dl className="details-grid">
              <div>
                <dt>Poziom organizacyjny</dt>
                <dd>{organizationLabels[info.level] || info.level}</dd>
              </div>
              <div>
                <dt>Aktualne działy</dt>
                <dd>
                  {displayText(
                    info.departments.map((d) => d.name).join(', ') || 'Brak bieżącego działu',
                  )}
                </dd>
              </div>
            </dl>
            {info.departments.map((d) => (
              <p className="muted" key={d.id}>
                {displayText(d.name)} · szef działu: {d.heads || 'Nie wskazano'} · nadzór:{' '}
                {d.supervisor || 'Nie wskazano'}
              </p>
            ))}
            <h3>Przynależność do grup</h3>
            {info.groups.length === 0 ? (
              <p className="muted">Brak aktywnych grup.</p>
            ) : (
              <ul className="organization-people">
                {info.groups.map((g) => (
                  <li key={g.id}>
                    <span>
                      <strong>{displayText(g.name)}</strong>
                      <small>
                        {g.isLeader ? 'Lider grupy' : 'Członek grupy'} · Lider: {g.leader}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted">
              Funkcje, liderów i składy grup ustawia się w zakładce Organizacja. Przynależność do
              grupy nie zmienia umowy, stanowiska ani wynagrodzenia.
            </p>
          </>
        )
      )}
    </section>
  );
}
