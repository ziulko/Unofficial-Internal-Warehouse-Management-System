import { displayText } from '@/lib/displayText';
import { Notifications } from '@/features/notifications/Notifications';
import { InvoicesPage } from '@/features/billing/InvoicesPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { ChatPage } from '@/features/messaging/ChatPage';
import { CalendarPage } from '@/features/calendar/CalendarPage';
import { OrganizationPage, organizationLabels } from '@/features/organization/OrganizationPage';
import { GovernancePage } from '@/features/governance/GovernancePage';
import { OrdersPage } from '@/features/purchasing/OrdersPage';
import { useEffect, useRef, useState } from 'react';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { api, mutate, getSystemInfo, ApiError } from '@/lib/api';
import { LoginPage } from '@/features/identity/LoginPage';
import type { SessionUser } from '@/features/identity/auth';
import { EmployeesPage } from '@/features/administration/EmployeesPage';
import { OwnProfile } from '@/features/identity/OwnProfile';
import { PasswordChange } from '@/features/identity/PasswordChange';
import { Icon } from '@/components/ui/Icon';
import { MyDepartmentPage } from '@/features/departments/MyDepartmentPage';

const sections = [
  'Pulpit',
  'Mój dział',
  'Organizacja',
  'Magazyn',
  'Zamówienia',
  'Komunikacja',
  'Kalendarz',
  'Faktury',
  'Pracownicy',
  'Administracja',
] as const;
type Section = (typeof sections)[number] | 'Mój profil' | 'Zmień hasło';
const sectionIcons: Record<string, string> = {
  Pulpit: 'grid',
  Organizacja: 'users',
  'Mój dział': 'users',
  Magazyn: 'warehouse',
  Zamówienia: 'invoice',
  Komunikacja: 'chat',
  Kalendarz: 'calendar',
  Faktury: 'invoice',
  Pracownicy: 'users',
  Administracja: 'settings',
};

const navigationGroups = [
  { title: 'Przestrzeń robocza', items: ['Pulpit', 'Mój dział', 'Organizacja'] },
  {
    title: 'Codzienna praca',
    items: ['Magazyn', 'Zamówienia', 'Komunikacja', 'Kalendarz', 'Faktury'],
  },
  { title: 'Zarządzanie', items: ['Pracownicy', 'Administracja'] },
] as const;

/**
 * Buduję widok głównej nawigacji i sesji aplikacji i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function App() {
  const [departmentTarget, setDepartmentTarget] = useState<{
    departmentId: number;
    assignmentId: number;
    requestKey: number;
  }>();
  useEffect(() => {
    /**
     * Otwieram szczegóły głównej nawigacji i sesji aplikacji.
     * @param e zdarzenie interfejsu
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const open = (e: Event) => {
      setDepartmentTarget({
        ...(e as CustomEvent<{ departmentId: number; assignmentId: number; requestKey: number }>)
          .detail,
        requestKey: Date.now(),
      });
      setSection('Mój dział');
    };
    window.addEventListener('open-department-member', open);
    return () => window.removeEventListener('open-department-member', open);
  }, []);
  const [chatChannel, setChatChannel] = useState<number>();
  const [calendarEvent, setCalendarEvent] = useState<number>();
  const [profileSection, setProfileSection] = useState<'dashboard' | 'tools'>();
  useEffect(() => {
    /**
     * Odczytuję lub zapisuję ustawienia głównej nawigacji i sesji aplikacji.
     * Nie przyjmuję argumentów.
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const settings = () => {
      setProfileSection('dashboard');
      setSection('Mój profil');
    };
    /**
     * Otwieram sekcję narzędzi pracownika w interfejsie.
     * Nie przyjmuję argumentów.
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const tools = () => {
      setProfileSection('tools');
      setSection('Mój profil');
    };
    window.addEventListener('open-profile-settings', settings);
    window.addEventListener('open-own-tools', tools);
    return () => {
      window.removeEventListener('open-profile-settings', settings);
      window.removeEventListener('open-own-tools', tools);
    };
  }, []);
  useEffect(() => {
    /**
     * Przekazuję do aplikacji żądanie otwarcia wybranej zakładki.
     * @param e zdarzenie interfejsu
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const navigate = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      if (sections.includes(next as (typeof sections)[number])) {
        if (next === 'Komunikacja') {
          setChatChannel(undefined);
        }
        if (next === 'Kalendarz') {
          setCalendarEvent(undefined);
        }
        setSection(next as Section);
      }
    };
    /**
     * Przygotowuję zdarzenie lub obsługuję wskazanie wydarzenia.
     * @param e zdarzenie interfejsu
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const event = (e: Event) => {
      setCalendarEvent((e as CustomEvent<number>).detail);
      setSection('Kalendarz');
    };
    window.addEventListener('dashboard-navigate', navigate);
    window.addEventListener('open-calendar-event', event);
    return () => {
      window.removeEventListener('dashboard-navigate', navigate);
      window.removeEventListener('open-calendar-event', event);
    };
  }, []);
  useEffect(() => {
    /**
     * Odczytuję profil w zakresie głównej nawigacji i sesji aplikacji.
     * Nie przyjmuję argumentów.
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const profile = () => {
      setProfileSection(undefined);
      setSection('Mój profil');
    };
    /**
     * Otwieram komunikator i wskazaną rozmowę.
     * @param e zdarzenie interfejsu
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const chat = (e: Event) => {
      setChatChannel((e as CustomEvent<number>).detail);
      setSection('Komunikacja');
    };
    window.addEventListener('open-own-profile', profile);
    window.addEventListener('open-chat-channel', chat);
    return () => {
      window.removeEventListener('open-own-profile', profile);
      window.removeEventListener('open-chat-channel', chat);
    };
  }, []);
  const [section, setSection] = useState<Section>('Pulpit');
  const [organizationDepartment, setOrganizationDepartment] = useState<number>();
  const [apiStatus, setApiStatus] = useState('Sprawdzanie API…');
  const [user, setUser] = useState<SessionUser | null>(null);
  const sessionActive = useRef(false);
  sessionActive.current = Boolean(user);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [notice, setNotice] = useState('');
  const userMenu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let active = true;
    api<SessionUser>('/auth/me')
      .then((value) => {
        if (active) {
          setUser(value);
        }
      })
      .catch((error) => {
        if (active && !(error instanceof ApiError && error.status === 401)) {
          setSessionError(
            'Nie udało się sprawdzić sesji. Możesz spróbować zalogować się ponownie.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setChecking(false);
        }
      });
    /**
     * Usuwam lokalny stan wygasłej sesji i kieruję użytkownika do logowania.
     * Nie przyjmuję argumentów.
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const expire = () => {
      setUser(null);
      setDepartmentTarget(undefined);
      setChatChannel(undefined);
      setCalendarEvent(undefined);
      setSection('Pulpit');
    };
    const sessionPoll = setInterval(() => {
      if (!sessionActive.current) {
        return;
      }
      api<SessionUser>('/auth/me')
        .then((value) => {
          if (active) {
            setUser(value);
          }
        })
        .catch(() => {});
    }, 15000);
    /**
     * Oznaczam zalogowane konto jako wymagające zmiany hasła, zachowując pozostały stan sesji.
     * Nie przyjmuję argumentów.
     * @returns Nie zwracam wartości; aktualizuję stan React.
     */
    const forceChange = () =>
      setUser((current) => (current ? { ...current, mustChangePassword: true } : null));
    window.addEventListener('session-expired', expire);
    window.addEventListener('password-change-required', forceChange);
    /**
     * Zamykam rozwijany panel po kliknięciu poza jego obszarem.
     * @param event zdarzenie aplikacji lub interfejsu
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const outside = (event: MouseEvent) => {
      if (
        event.target instanceof Node &&
        userMenu.current &&
        !userMenu.current.contains(event.target)
      ) {
        userMenu.current.open = false;
      }
    };
    /**
     * Ponownie wczytuję strukturę organizacyjną po zmianie.
     * Nie przyjmuję argumentów.
     * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
     */
    const refreshOrganization = () => {
      api<SessionUser>('/auth/me')
        .then((value) => setUser(value))
        .catch(() => {});
    };
    window.addEventListener('organization-updated', refreshOrganization);
    document.addEventListener('mousedown', outside);
    return () => {
      active = false;
      clearInterval(sessionPoll);
      window.removeEventListener('session-expired', expire);
      window.removeEventListener('password-change-required', forceChange);
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('organization-updated', refreshOrganization);
    };
  }, []);
  /**
   * Kończę sesję bieżącego użytkownika.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function logout() {
    setLoggingOut(true);
    setSessionError('');
    try {
      await mutate<void>('/auth/logout');
      setUser(null);
      setDepartmentTarget(undefined);
      setChatChannel(undefined);
      setCalendarEvent(undefined);
      setSection('Pulpit');
    } catch {
      setSessionError('Nie udało się wylogować. Spróbuj ponownie.');
    } finally {
      setLoggingOut(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    getSystemInfo(controller.signal)
      .then((info) => setApiStatus(`API v${info.version} dostępne`))
      .catch(() => {
        if (!controller.signal.aborted) {
          setApiStatus('API niedostępne · tryb podglądu');
        }
      });
    return () => controller.abort();
  }, []);
  if (checking) {
    return (
      <main className="session-loading" role="status">
        Sprawdzanie sesji…
      </main>
    );
  }
  if (!user) {
    return (
      <>
        {notice && (
          <p role="status" className="form-success">
            {displayText(notice)}
          </p>
        )}
        {sessionError && (
          <p role="alert" className="form-error">
            {sessionError}
          </p>
        )}
        <LoginPage
          onLogin={(value) => {
            setUser(value);
            setSessionError('');
            setNotice('');
          }}
        />
      </>
    );
  }
  const userLabel =
    user.role === 'ADMIN' && user.organizationLevel === 'EMPLOYEE'
      ? 'Administrator systemu'
      : (organizationLabels[user.organizationLevel] || 'Pracownik') +
        (user.role === 'ADMIN' ? ' · Administrator systemu' : '');
  const visibleSections = sections.filter((name) =>
    name === 'Pracownicy'
      ? user.canViewEmployees
      : name === 'Administracja'
        ? ['ADMIN', 'OWNER'].includes(user.role)
        : true,
  );
  /**
   * Przekazuję do aplikacji żądanie otwarcia wybranej zakładki.
   * @param next nowy stan lub kolejny element
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function navigate(next: Section) {
    if (next === 'Mój profil') {
      setProfileSection(undefined);
    }
    if (next === 'Kalendarz') {
      setCalendarEvent(undefined);
    }
    if (next === 'Komunikacja') {
      setChatChannel(undefined);
    }
    setOrganizationDepartment(undefined);
    setSection(next);
    if (userMenu.current) {
      userMenu.current.open = false;
    }
  }
  /**
   * Odświeżam stan sesji po zapisaniu nowego hasła.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function passwordChanged() {
    setUser(null);
    setDepartmentTarget(undefined);
    setChatChannel(undefined);
    setCalendarEvent(undefined);
    setSection('Pulpit');
    setNotice('Hasło zostało zmienione. Zaloguj się nowym hasłem.');
  }
  return (
    <div className="app-shell">
      <div className={'sidebar-rail' + (pinned ? ' pinned' : '')}>
        <aside className={`sidebar auto-sidebar${pinned ? ' pinned' : ''}`}>
          <div className="sidebar-header">
            <a className="brand compact-brand" href="/" aria-label="UIWMS - pulpit">
              <span>U</span>
              <span className="sidebar-label">IWMS</span>
            </a>
            <button
              className="sidebar-pin"
              aria-label={displayText(pinned ? 'Odepnij menu' : 'Przypnij menu')}
              aria-pressed={pinned}
              title={displayText(pinned ? 'Odepnij menu' : 'Przypnij menu')}
              onClick={() => setPinned((v) => !v)}
            >
              <Icon name="pin" />
            </button>
          </div>
          <nav className="workspace-nav" aria-label="Główna nawigacja">
            {navigationGroups.map((group) => {
              const items = group.items.filter((name) => visibleSections.includes(name));
              return items.length ? (
                <section className="sidebar-group" key={group.title}>
                  <h2 className="sidebar-group-heading">
                    <span className="sidebar-label">{displayText(group.title)}</span>
                    <i aria-hidden="true" />
                  </h2>
                  <div className="sidebar-group-items">
                    {items.map((name) => (
                      <button
                        key={name}
                        title={displayText(name)}
                        aria-label={displayText(name)}
                        className={section === name ? 'nav-item active' : 'nav-item'}
                        aria-current={section === name ? 'page' : undefined}
                        onClick={() => navigate(name)}
                      >
                        <Icon name={sectionIcons[name]} className="nav-icon" />
                        <span className="sidebar-label">{displayText(name)}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null;
            })}
          </nav>
          <div className="sidebar-account">
            <span className="sidebar-account-icon">
              <Icon name="user" />
            </span>
            <div className="sidebar-label">
              <strong>{displayText(user.displayName)}</strong>
              <small>{userLabel}</small>
            </div>
          </div>
        </aside>
      </div>
      <div className="workspace">
        <header className="topbar">
          <div className="workspace-breadcrumb">
            <Icon name="grid" />
            <span className="breadcrumb-root">Przestrzeń robocza</span>
            <span className="breadcrumb-divider" aria-hidden="true">
              /
            </span>
            <strong>{user.mustChangePassword ? 'Zmień hasło' : section}</strong>
          </div>
          <div className="user-actions">
            {!user.mustChangePassword && <Notifications key={user.id} bell />}
            <details
              className="user-menu"
              ref={userMenu}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                }
              }}
            >
              <summary>
                <span className="user-avatar">
                  <Icon name="user" />
                </span>
                <span>
                  <strong>{displayText(user.displayName)}</strong>
                  <small>
                    {user.role === 'OWNER'
                      ? 'Właściciel'
                      : user.role === 'ADMIN'
                        ? 'Administrator'
                        : 'Pracownik'}
                  </small>
                </span>
                <Icon name="chevron" />
              </summary>
              <div className="user-dropdown">
                <button onClick={() => navigate('Mój profil')}>
                  <Icon name="user" />
                  Mój profil
                </button>
                <button onClick={() => navigate('Zmień hasło')}>
                  <Icon name="lock" />
                  Zmień hasło
                </button>
                <button onClick={logout} disabled={loggingOut}>
                  <Icon name="logout" />
                  {loggingOut ? 'Wylogowywanie…' : 'Wyloguj'}
                </button>
              </div>
            </details>
          </div>
        </header>
        <main>
          {sessionError && (
            <p role="alert" className="form-error">
              {sessionError}
            </p>
          )}
          {user.mustChangePassword || section === 'Zmień hasło' ? (
            <PasswordChange required={user.mustChangePassword} onChanged={passwordChanged} />
          ) : section === 'Mój profil' ? (
            <OwnProfile
              user={user}
              onChangePassword={() => navigate('Zmień hasło')}
              initialSection={profileSection}
            />
          ) : section === 'Organizacja' ? (
            <OrganizationPage initialDepartmentId={organizationDepartment} />
          ) : section === 'Magazyn' ? (
            <InventoryPage />
          ) : section === 'Komunikacja' ? (
            <ChatPage initialChannel={chatChannel} />
          ) : section === 'Kalendarz' ? (
            <CalendarPage initialEvent={calendarEvent} />
          ) : section === 'Faktury' ? (
            <InvoicesPage />
          ) : section === 'Zamówienia' ? (
            <OrdersPage />
          ) : section === 'Administracja' ? (
            <GovernancePage user={user} />
          ) : section === 'Mój dział' ? (
            <MyDepartmentPage
              initialTarget={departmentTarget}
              onOpenGroups={(departmentId) => {
                setOrganizationDepartment(departmentId);
                setSection('Organizacja');
              }}
            />
          ) : section === 'Pulpit' ? (
            <DashboardPage user={user} />
          ) : section === 'Pracownicy' && user.canViewEmployees ? (
            <EmployeesPage user={user} />
          ) : (
            <>
              <p className="eyebrow">MODUŁ W PRZYGOTOWANIU</p>
              <h1>{section}</h1>
              <p className="empty-state">
                Struktura modułu jest gotowa do dalszej rozbudowy. Funkcje i dane dodamy w kolejnych
                etapach.
              </p>
            </>
          )}
        </main>
        <footer className="main-footer">
          <div className="footer-brand">
            <strong>UIWMS</strong>
            <span>Przestrzeń dla sprawnej pracy.</span>
          </div>
          <span
            className={
              'api-status footer-api-status' +
              (apiStatus.startsWith('API niedostępne') ? ' unavailable' : '')
            }
            role="status"
          >
            <i aria-hidden="true" />
            {apiStatus}
          </span>
        </footer>
      </div>
    </div>
  );
}
