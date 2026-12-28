import { displayText } from '@/lib/displayText';
import { ProfileHeroArt } from '@/components/ui/ProfileHeroArt';
import { useState } from 'react';
import type { SessionUser } from '@/features/identity/auth';
import { OneTimeCredentials } from '@/features/identity/AccountPanel';
import { Icon } from '@/components/ui/Icon';
import { organizationLabels } from '@/features/organization/OrganizationPage';
import { ProfileDetails, type ProfileView } from './ProfileDetails';
import { date, positionWarningLabels, type Profile } from './employees';
const sections: { id: ProfileView; title: string; icon: string; hint: string }[] = [
  { id: 'personal', title: 'Informacje', icon: 'user', hint: 'Dane pracownika i kontakt' },
  { id: 'employment', title: 'Zatrudnienie', icon: 'invoice', hint: 'Okresy, stanowiska i umowy' },
  { id: 'tools', title: 'Narzędzia', icon: 'warehouse', hint: 'Wydania i rozliczenia zwrotów' },
  { id: 'organization', title: 'Zespół i grupy', icon: 'users', hint: 'Funkcja w organizacji' },
  { id: 'account', title: 'Konto i dostęp', icon: 'lock', hint: 'Logowanie i uprawnienia' },
  { id: 'history', title: 'Historia zmian', icon: 'history', hint: 'Autorzy i daty zmian' },
];
/**
 * Buduję widok profilu pracownika i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola profile, user, onUpdated, onBack.
 * @returns elementy React składające się na opisany widok
 */
export function EmployeeProfile({
  profile,
  user,
  onUpdated,
  onBack,
}: {
  profile: Profile;
  user: SessionUser;
  onUpdated: (value: Profile) => void;
  onBack: () => void;
}) {
  const [section, setSection] = useState<ProfileView>('personal');
  const e = profile.employee,
    name = e.firstName + ' ' + e.lastName,
    initials = (e.firstName[0] + e.lastName[0]).toUpperCase(),
    current = sections.find((s) => s.id === section)!;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
  const assignments = profile.assignments.filter(
    (a) => a.validFrom <= today && (!a.validTo || a.validTo >= today),
  );
  return (
    <div className="employee-profile own-profile">
      <div className="employee-profile-top">
        <button className="employee-back" onClick={onBack}>
          <Icon name="arrow-left" />
          Lista pracowników
        </button>
        <span className="employee-access-note">
          <Icon name={user.canManageEmployees ? 'settings' : 'lock'} />
          {user.canManageEmployees
            ? 'Dostęp do edycji zgodnie z uprawnieniami'
            : 'Podgląd danych pracownika'}
        </span>
      </div>
      <div className="profile-page-heading">
        <span className="section-kicker">ZESPÓŁ I ZATRUDNIENIE</span>
        <h1>Profil pracownika</h1>
        <p>Dane, wyposażenie i historia zatrudnienia w jednym miejscu.</p>
      </div>
      <section
        className="profile-hero profile-hero-illustrated"
        aria-label="Podsumowanie pracownika"
      >
        <ProfileHeroArt />
        <div className="profile-identity">
          <div className="profile-large-avatar" aria-hidden="true">
            {initials}
          </div>
          <div>
            <span className="profile-role-label">
              {organizationLabels[e.organizationLevel] || 'Pracownik'}
            </span>
            <h2>{displayText(name)}</h2>
            <p>
              {displayText(
                assignments
                  .map((a) => a.positionTitle)
                  .filter(Boolean)
                  .join(' · ') || 'Brak aktualnego stanowiska',
              )}
            </p>
            <div className="employee-identity-tags">
              <span>{e.employeeNumber}</span>
              <span>ID {e.id}</span>
              {e.leadingGroups && <span>Lider grup: {e.leadingGroups}</span>}
            </div>
          </div>
        </div>
        <dl className="profile-hero-facts">
          <div>
            <dt>
              <Icon name="users" />
              Aktualne działy
            </dt>
            <dd>{displayText(e.departments || 'Brak przypisanego działu')}</dd>
          </div>
          <div>
            <dt>
              <Icon name="mail" />
              E-mail
            </dt>
            <dd>{e.email || 'Nie podano'}</dd>
          </div>
          <div>
            <dt>
              <Icon name="calendar" />
              Pierwsze zatrudnienie
            </dt>
            <dd>{date(e.hiredOn)}</dd>
          </div>
        </dl>
      </section>
      {e.positionWarnings.length > 0 && (
        <section className="employee-profile-warning" role="status">
          <Icon name="alert" />
          <div>
            <strong>Przypisanie stanowiska wymaga uwagi</strong>
            <ul>
              {e.positionWarnings.map((code) => (
                <li key={code}>{positionWarningLabels[code] || code}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
      {profile.createdAccount && <OneTimeCredentials key={e.id} value={profile.createdAccount} />}
      <div className="profile-workspace">
        <aside className="profile-navigation">
          <p className="section-kicker">KARTA PRACOWNIKA</p>
          <nav aria-label="Sekcje profilu pracownika">
            {sections.map((s) => (
              <button
                key={s.id}
                aria-current={section === s.id ? 'page' : undefined}
                className={section === s.id ? 'active' : ''}
                onClick={() => setSection(s.id)}
              >
                <Icon name={s.icon} />
                <span>
                  <strong>{displayText(s.title)}</strong>
                  <small>{s.hint}</small>
                </span>
                <span className="profile-nav-arrow" aria-hidden="true">
                  ›
                </span>
              </button>
            ))}
          </nav>
          <div className="profile-nav-note">
            <Icon name="lock" />
            <p>Widoczność wynagrodzeń, historii i operacji na koncie wynika z Twoich uprawnień.</p>
          </div>
        </aside>
        <section className="profile-content" key={section} aria-label={displayText(current.title)}>
          <div className="profile-section-heading">
            <span className="section-kicker">KARTA PRACOWNIKA · ID {e.id}</span>
            <h2>{displayText(current.title)}</h2>
            <p>{current.hint}</p>
          </div>
          <ProfileDetails
            key={e.id + ':' + section}
            view={section}
            profile={profile}
            user={user}
            showNotices={false}
            onUpdated={onUpdated}
          />
        </section>
      </div>
    </div>
  );
}
