import { displayText } from '@/lib/displayText';
import { ProfileHeroArt } from '@/components/ui/ProfileHeroArt';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { type Profile, date } from '@/features/administration/employees';
import { ProfileDetails, type ProfileView } from '@/features/administration/ProfileDetails';
import { AccountHistory, type AccountEvent } from './AccountHistory';
import { DashboardPreferences } from '@/features/dashboard/DashboardPreferences';
import { Icon } from '@/components/ui/Icon';
import { organizationLabels } from '@/features/organization/OrganizationPage';
import type { SessionUser } from './auth';
type Section =
  'personal' | 'employment' | 'tools' | 'organization' | 'account' | 'history' | 'dashboard';
const sections: { id: Section; title: string; icon: string; hint: string }[] = [
  { id: 'personal', title: 'Informacje', icon: 'user', hint: 'Twoja karta pracownika' },
  { id: 'employment', title: 'Zatrudnienie', icon: 'invoice', hint: 'Umowy, stanowiska i stawki' },
  { id: 'tools', title: 'Narzędzia', icon: 'warehouse', hint: 'Wydania i rozliczenia zwrotów' },
  {
    id: 'organization',
    title: 'Zespół i grupy',
    icon: 'users',
    hint: 'Twoje miejsce w organizacji',
  },
  { id: 'account', title: 'Konto i bezpieczeństwo', icon: 'lock', hint: 'Logowanie i dostęp' },
  { id: 'history', title: 'Historia zmian', icon: 'history', hint: 'Zdarzenia dotyczące profilu' },
  {
    id: 'dashboard',
    title: 'Wygląd pulpitu',
    icon: 'grid',
    hint: 'Kafelki, kolejność i szerokość',
  },
];
/**
 * Buduję widok własnego profilu i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola user, onChangePassword, initialSection.
 * @returns elementy React składające się na opisany widok
 */
export function OwnProfile({
  user,
  onChangePassword,
  initialSection,
}: {
  user: SessionUser;
  onChangePassword: () => void;
  initialSection?: 'dashboard' | 'tools';
}) {
  const [profile, setProfile] = useState<Profile | null>(null),
    [history, setHistory] = useState<AccountEvent[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0),
    [section, setSection] = useState<Section>(initialSection || 'personal');
  useEffect(() => {
    setSection(initialSection || 'personal');
  }, [initialSection]);
  useEffect(() => {
    /**
     * Przełączam własny profil na sekcję wydanych narzędzi.
     * Nie przyjmuję argumentów.
     * @returns Nie zwracam wartości; ustawiam sekcję tools.
     */
    const tools = () => setSection('tools');
    /**
     * Przełączam własny profil na ustawienia kafelków pulpitu.
     * Nie przyjmuję argumentów.
     * @returns Nie zwracam wartości; ustawiam sekcję dashboard.
     */
    const settings = () => setSection('dashboard');
    window.addEventListener('open-own-tools', tools);
    window.addEventListener('open-profile-settings', settings);
    return () => {
      window.removeEventListener('open-own-tools', tools);
      window.removeEventListener('open-profile-settings', settings);
    };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    /**
     * Wczytuję dane własnego profilu.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończenia operacji
     */
    async function load() {
      try {
        if (user.employeeId !== null) {
          const p = await api<Profile>('/employees/me');
          if (active) {
            setProfile(p);
          }
        } else {
          const h = await api<AccountEvent[]>('/account/history');
          if (active) {
            setHistory(h);
          }
        }
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : 'Nie udało się pobrać profilu.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [user.id, user.employeeId, revision]);
  const initials = user.displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase(),
    current = sections.find((s) => s.id === section)!;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
  const assignment = profile?.assignments.find(
    (a) => a.validFrom <= today && (!a.validTo || a.validTo >= today),
  );
  const role =
    organizationLabels[user.organizationLevel] ||
    (user.role === 'OWNER' ? 'Właściciel' : 'Pracownik');
  return (
    <div className="own-profile">
      <div className="profile-page-heading">
        <span className="section-kicker">KONTO I USTAWIENIA</span>
        <h1>Mój profil</h1>
        <p>Twoje dane, wyposażenie i przestrzeń pracy.</p>
      </div>
      <section
        className="profile-hero profile-hero-illustrated"
        aria-label="Podsumowanie mojego profilu"
      >
        <ProfileHeroArt />
        <div className="profile-identity">
          <div className="profile-large-avatar" aria-hidden="true">
            {initials}
          </div>
          <div>
            <span className="profile-role-label">
              {role}
              {user.role === 'ADMIN' ? ' · Administrator systemu' : ''}
            </span>
            <h2>{displayText(user.displayName)}</h2>
            <p>
              {displayText(assignment?.positionTitle || 'Konto firmowe')}
              {profile?.employee.employeeNumber ? ' · ' + profile.employee.employeeNumber : ''}
            </p>
          </div>
        </div>
        <dl className="profile-hero-facts">
          <div>
            <dt>
              <Icon name="users" />
              Dział
            </dt>
            <dd>{displayText(profile?.employee.departments || 'Brak przypisanego działu')}</dd>
          </div>
          <div>
            <dt>
              <Icon name="user" />
              Login
            </dt>
            <dd>{user.username}</dd>
          </div>
          <div>
            <dt>
              <Icon name="calendar" />
              Pierwsze zatrudnienie
            </dt>
            <dd>{profile ? date(profile.employee.hiredOn) : 'Brak danych'}</dd>
          </div>
        </dl>
      </section>
      <div className="profile-workspace">
        <aside className="profile-navigation">
          <p className="section-kicker">TWÓJ PROFIL</p>
          <nav aria-label="Sekcje mojego profilu">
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
            <p>Dane i dostęp do funkcji są zgodne z uprawnieniami Twojego konta.</p>
          </div>
        </aside>
        <section className="profile-content" aria-label={displayText(current.title)} key={section}>
          {section === 'dashboard' ? (
            <DashboardPreferences />
          ) : (
            <>
              <div className="profile-section-heading">
                <span className="section-kicker">MÓJ PROFIL</span>
                <h2>{displayText(current.title)}</h2>
                <p>{current.hint}</p>
              </div>
              {section === 'account' && (
                <div className="profile-security-card">
                  <span className="tile-icon">
                    <Icon name="lock" />
                  </span>
                  <div>
                    <h3>Twoje hasło, pod Twoją kontrolą</h3>
                    <p>Zmieniaj hasło w ustawieniach bezpieczeństwa swojego konta.</p>
                  </div>
                  <button className="secondary-button" onClick={onChangePassword}>
                    Zmień moje hasło
                  </button>
                </div>
              )}
              {error && (
                <p role="alert" className="form-error">
                  {displayText(error)}{' '}
                  <button className="secondary-button" onClick={() => setRevision((r) => r + 1)}>
                    Ponów
                  </button>
                </p>
              )}
              {loading ? (
                <p role="status">Ładowanie profilu…</p>
              ) : profile ? (
                <ProfileDetails
                  key={profile.employee.id + ':' + section}
                  view={section as ProfileView}
                  profile={profile}
                  user={user}
                  onUpdated={setProfile}
                />
              ) : (
                !error &&
                (section === 'account' || section === 'history' ? (
                  <section className="panel">
                    <h2>Historia konta</h2>
                    <AccountHistory events={history} />
                  </section>
                ) : (
                  <div className="profile-unlinked">
                    <Icon name="user" />
                    <h3>Konto bez karty pracownika</h3>
                    <p>
                      Twoje konto nie jest jeszcze połączone z kartą pracownika. Ustawienia pulpitu
                      oraz zmiana hasła są dostępne w menu po lewej.
                    </p>
                  </div>
                ))
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
