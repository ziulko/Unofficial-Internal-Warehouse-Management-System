import { Icon } from './Icon';

/** Decorative illustration shared by both profile headers. */
/**
 * Rysuję dekoracyjną grafikę nagłówka profilu, bez przekazywania stanu konta.
 * Dane wejściowe: pola kind, person.
 * @returns elementy React składające się na opisany widok
 */
export function ProfileHeroArt({ kind = 'person' }: { kind?: 'person' | 'team' }) {
  return (
    <div className="profile-hero-art" aria-hidden="true">
      <div className="profile-art-orbit" />
      <div className="profile-art-back" />
      <div className="profile-art-card">
        <span className="profile-art-user">
          <Icon name={kind === 'team' ? 'users' : 'user'} />
        </span>
        <div className="profile-art-lines">
          <i />
          <i />
        </div>
        <div className="profile-art-divider" />
        <div className="profile-art-fields">
          <i />
          <i />
          <i />
        </div>
      </div>
      <span className="profile-art-team">
        <Icon name={kind === 'team' ? 'grid' : 'users'} />
      </span>
      <span className="profile-art-calendar">
        <Icon name="calendar" />
      </span>
      <span className="profile-art-spark" />
    </div>
  );
}
