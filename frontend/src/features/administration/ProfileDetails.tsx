import { displayText } from '@/lib/displayText';
import { ToolAssignments } from '@/features/inventory/ToolAssignments';
import { EmployeeOrganization } from '@/features/organization/EmployeeOrganization';
import { positionWarningLabels } from './employees';
import { useState } from 'react';
import { AccountPanel, OneTimeCredentials } from '@/features/identity/AccountPanel';
import type { SessionUser } from '@/features/identity/auth';
import { date, type Profile } from './employees';
import { EmployeeEditForm, type EditMode } from './EmployeeEditForm';
import { EmployeeChanges } from './EmployeeChanges';

export type ProfileView =
  'all' | 'personal' | 'employment' | 'tools' | 'organization' | 'history' | 'account';
/**
 * Buduję widok profilu pracownika i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola profile, initialProfile, user, onUpdated, view, showNotices.
 * @returns elementy React składające się na opisany widok
 */
export function ProfileDetails({
  profile: initialProfile,
  user,
  onUpdated,
  view = 'all',
  showNotices = true,
}: {
  profile: Profile;
  user: SessionUser;
  onUpdated?: (value: Profile) => void;
  view?: ProfileView;
  showNotices?: boolean;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [editing, setEditing] = useState<{
    mode: EditMode;
    contractId?: number;
    periodId?: number;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  /**
   * Sprawdzam, czy aktualny widok profilu obejmuje wskazaną sekcję.
   * @param part sekcja profilu, której widoczność sprawdzam
   * @returns true dla widoku wszystkich sekcji lub wybranej sekcji part
   */
  const show = (part: ProfileView) => view === 'all' || view === part;
  const editable = user.canManageEmployees && user.canViewEmployees;
  if (editing) {
    return (
      <>
        <p className="eyebrow">
          {displayText(profile.employee.firstName)} {displayText(profile.employee.lastName)}
        </p>
        <EmployeeEditForm
          profile={profile}
          mode={editing.mode}
          contractId={editing.contractId}
          periodId={editing.periodId}
          onCancel={() => setEditing(null)}
          onSaved={(value) => {
            setProfile(value);
            setEditing(null);
            setSaved(true);
            onUpdated?.(value);
          }}
        />
      </>
    );
  }
  /**
   * Formatuję kwotę jako walutę w polskiej lokalizacji, używając przekazanego kodu waluty.
   * @param amount kwota
   * @param currency kod waluty
   * @returns kwota z oznaczeniem waluty przygotowana przez Intl.NumberFormat
   */
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat('pl-PL', { style: 'currency', currency }).format(amount);
  return (
    <>
      {saved && (
        <p className="form-success" role="status">
          Zapisano zmiany. Poprzednie wartości są dostępne w historii zgodnie z uprawnieniami.
        </p>
      )}
      {showNotices && profile.employee.positionWarnings.length > 0 && (
        <section className="warning-banner" role="status">
          <strong>Przypisanie stanowiska wymaga uwagi</strong>
          <ul>
            {profile.employee.positionWarnings.map((code) => (
              <li key={code}>{positionWarningLabels[code] || code}</li>
            ))}
          </ul>
        </section>
      )}
      {showNotices && profile.createdAccount && (
        <OneTimeCredentials value={profile.createdAccount} />
      )}
      {show('personal') && (
        <>
          <section className="panel">
            {editable && (
              <button
                className="secondary-button profile-edit-button"
                onClick={() => setEditing({ mode: 'personal' })}
              >
                Edytuj dane
              </button>
            )}
            <span className="badge">{profile.employee.employeeNumber}</span>
            <h2>
              {displayText(
                view === 'personal'
                  ? 'Dane pracownika'
                  : profile.employee.firstName + ' ' + profile.employee.lastName,
              )}
            </h2>
            <dl className="details-grid">
              <div>
                <dt>E-mail</dt>
                <dd>{profile.employee.email || 'Brak danych'}</dd>
              </div>
              <div>
                <dt>Pierwsze zatrudnienie</dt>
                <dd>{date(profile.employee.hiredOn)}</dd>
              </div>
              <div>
                <dt>Aktualne działy</dt>
                <dd>
                  {displayText(profile.employee.departments || 'Brak aktualnego przypisania')}
                </dd>
              </div>
              <div>
                <dt>Koniec ostatniego okresu</dt>
                <dd>{date(profile.employee.leftOn)}</dd>
              </div>
            </dl>
          </section>
        </>
      )}
      {show('employment') && (
        <>
          <section className="panel">
            <div className="section-heading">
              <h2>Okresy zatrudnienia</h2>
              {editable && (
                <button
                  className="secondary-button"
                  onClick={() => setEditing({ mode: 'employment' })}
                >
                  Dodaj powrót do firmy
                </button>
              )}
            </div>
            <p className="muted">
              Każdy powrót jest osobnym okresem. Przerwy między okresami nie są liczone jako
              zatrudnienie.
            </p>
            {profile.employmentPeriods.map((period) => (
              <div className="history-row" key={period.id}>
                <strong>
                  {date(period.validFrom)} -{' '}
                  {period.validTo ? date(period.validTo) : 'bez daty zakończenia'}
                </strong>
                {editable && (
                  <button
                    className="secondary-button"
                    onClick={() => setEditing({ mode: 'employment', periodId: period.id })}
                  >
                    Edytuj okres / zakończ zatrudnienie
                  </button>
                )}
              </div>
            ))}
          </section>
        </>
      )}
      {show('employment') && (
        <>
          <section className="panel">
            <div className="section-heading">
              <h2>Działy i stanowiska</h2>
              {editable && (
                <button
                  className="secondary-button"
                  onClick={() => setEditing({ mode: 'department' })}
                >
                  Awans / zmień stanowisko lub dział
                </button>
              )}
            </div>
            {profile.assignments.map((item) => (
              <div className="history-row" key={item.id}>
                <strong>{displayText(item.department)}</strong>
                <span>{displayText(item.positionTitle || 'Nie podano stanowiska')}</span>
                {item.positionId && (
                  <small className={item.accessApproved ? 'muted' : 'attention-text'}>
                    {item.accessApproved
                      ? item.accessSource === 'LEGACY'
                        ? 'Dotychczasowy dostęp sprzed zatwierdzeń'
                        : 'Zatwierdzono prawa stanowiska'
                      : 'Prawa stanowiska wymagają zatwierdzenia'}
                  </small>
                )}
                <small>
                  {date(item.validFrom)} - {item.validTo ? date(item.validTo) : 'bezterminowo'}
                </small>
              </div>
            ))}
          </section>
        </>
      )}
      {show('employment') && (
        <>
          <section className="panel">
            {editable && (
              <button
                className="secondary-button profile-edit-button"
                onClick={() => setEditing({ mode: 'contract' })}
              >
                Dodaj kolejną umowę
              </button>
            )}
            <h2>{profile.compensationVisible ? 'Umowy i wynagrodzenie' : 'Umowy'}</h2>
            {!profile.compensationVisible && (
              <p className="muted">Nie masz uprawnień do podglądu wynagrodzeń.</p>
            )}
            {profile.contracts.length === 0 && <p className="muted">Brak zapisanych umów.</p>}
            {profile.contracts.map((item) => (
              <article className="contract" key={item.id}>
                {(editable || (user.canViewEmployees && user.canManageCompensation)) && (
                  <div className="contract-actions">
                    {editable && (
                      <button
                        className="secondary-button"
                        onClick={() => setEditing({ mode: 'contract', contractId: item.id })}
                      >
                        Edytuj umowę
                      </button>
                    )}
                    {user.canManageCompensation && (
                      <button
                        className="secondary-button"
                        onClick={() => setEditing({ mode: 'rate', contractId: item.id })}
                      >
                        Zmień stawkę
                      </button>
                    )}
                  </div>
                )}
                <h3>
                  {item.type} · {item.number}
                </h3>
                <p className="muted">
                  {date(item.validFrom)} - {item.validTo ? date(item.validTo) : 'bezterminowo'} ·{' '}
                  {item.weeklyHours ?? 'Brak danych'} godz./tydz.
                </p>
                {profile.compensationVisible &&
                  (item.rates.length === 0 ? (
                    <p className="muted">Nie podano stawki.</p>
                  ) : (
                    item.rates.map((rate, index) => (
                      <div className="rate-card" key={index}>
                        <div className="salary">
                          <strong>{money(rate.amount, rate.currency)}</strong>
                          <span>
                            {rate.rateBasis === 'HOUR' ? '/ godz.' : '/ mies.'} ·{' '}
                            {rate.amountBasis === 'GROSS'
                              ? 'brutto'
                              : rate.amountBasis === 'NET'
                                ? 'netto'
                                : 'kwota fakturowana'}
                          </span>
                          <small>
                            Od {date(rate.validFrom)}
                            {rate.validTo ? ` do ${date(rate.validTo)}` : ''}
                          </small>
                        </div>
                        {rate.monthlyAmount !== null && (
                          <div className="monthly-salary">
                            <span>
                              {rate.monthlyEstimated
                                ? 'Szacunkowo miesięcznie'
                                : 'Stawka miesięczna'}
                            </span>
                            <strong>{money(rate.monthlyAmount, rate.currency)}</strong>
                            {rate.monthlyEstimated && (
                              <small>
                                Stawka × {item.weeklyHours} godz./tydz. × 52 ÷ 12. Szacunek, bez
                                rozliczenia obecności, urlopów i nadgodzin.
                              </small>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  ))}
              </article>
            ))}
          </section>
        </>
      )}
      {show('tools') && (
        <>
          <ToolAssignments key={profile.employee.id} employeeId={profile.employee.id} />
        </>
      )}
      {show('organization') && (
        <>
          <EmployeeOrganization employeeId={profile.employee.id} />
        </>
      )}
      {show('history') && (
        <>
          <EmployeeChanges employeeId={profile.employee.id} version={profile.employee.version} />
        </>
      )}
      {show('account') && (
        <>
          <AccountPanel employeeId={profile.employee.id} user={user} />
        </>
      )}
    </>
  );
}
