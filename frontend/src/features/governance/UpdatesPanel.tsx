import { displayText } from '@/lib/displayText';
import { useEffect, useState } from 'react';
import { api, mutate } from '@/lib/api';
interface Build {
  version: string;
  revision: string;
  sourceDirty: string;
  imageId: string;
}
interface UpdateStatus {
  mode: string;
  installationAvailable: boolean;
  status: string;
  repository?: string;
  branch?: string;
  checkedAt?: string;
  branchSha?: string;
  branchComparison: string;
  releaseComparison: string;
  local?: { backend: Build; frontend: Build };
  release?: { tag: string; revision: string; publishedAt: string; notes: string } | null;
}
const statuses: Record<string, string> = {
  not_configured: 'Integracja z repozytorium jest wyłączona',
  not_checked: 'Nie sprawdzono repozytorium',
  checked: 'Sprawdzono gałąź i wydanie',
  no_release: 'Gałąź sprawdzona, brak opublikowanego wydania',
  authentication_required: 'Wymagany dostęp do prywatnego repozytorium',
  repository_unavailable: 'Repozytorium jest prywatne lub niedostępne',
  access_or_rate_limit: 'Brak uprawnień lub przekroczony limit GitHub API',
  github_unavailable: 'GitHub jest chwilowo niedostępny',
  check_failed: 'Nie udało się sprawdzić wersji',
  invalid_response: 'Nieprawidłowa odpowiedź GitHub',
  invalid_configuration: 'Konfiguracja repozytorium wymaga poprawienia',
};
const comparisons: Record<string, string> = {
  same: 'Ten sam commit',
  different: 'Inny commit',
  unknown: 'Nie można jeszcze potwierdzić zgodności',
  local_changes: 'Lokalna wersja zawiera zmiany spoza commita',
  mixed_versions: 'Backend i frontend pochodzą z różnych commitów',
};
/**
 * Buduję widok aktualizacji systemu i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function UpdatesPanel() {
  const [data, setData] = useState<UpdateStatus>(),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false),
    [notice, setNotice] = useState('');
  /**
   * Wczytuję dane aktualizacji systemu.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function load() {
    try {
      setData(await api<UpdateStatus>('/operations/updates'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie mogę odczytać stanu aktualizacji.');
    }
  }
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, []);
  /**
   * Uruchamiam sprawdzenie stanu wskazanego zasobu.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function check() {
    setPending(true);
    setError('');
    try {
      await mutate('/operations/updates/check');
      setNotice('Przekazano prośbę o sprawdzenie do agenta. Stan odświeży się automatycznie.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie mogę zlecić sprawdzenia.');
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel backups-panel">
      <header className="profile-section-heading">
        <span className="section-kicker">WERSJE I WDROŻENIA</span>
        <h2>Aktualizacje systemu</h2>
        <p>Sprawdzam pochodzenie uruchomionej wersji i przygotowuję obsługę przyszłych wydań.</p>
      </header>
      <p className="warning-banner">
        <strong>Wersja szkieletowa.</strong> Instalacja, planowanie wdrożenia i powrót do
        poprzedniego obrazu pozostają nieaktywne. Integrację z GitHub włączę po przygotowaniu
        repozytorium i wydań.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {displayText(error)}
        </p>
      )}
      {notice && (
        <p className="form-success" role="status">
          {displayText(notice)}
        </p>
      )}
      {!data ? (
        <p role="status">Ładowanie metadanych...</p>
      ) : (
        <>
          <div className="backup-facts">
            <div>
              <span>Repozytorium</span>
              <strong>
                {data.repository || 'ziulko/Unofficial-Internal-Warehouse-Management-System'}
              </strong>
            </div>
            <div>
              <span>Gałąź</span>
              <strong>{data.branch || 'main'}</strong>
            </div>
            <div>
              <span>Status integracji</span>
              <strong>{statuses[data.status] || data.status}</strong>
            </div>
            <div>
              <span>Ostatnia próba sprawdzenia</span>
              <strong>
                {data.checkedAt ? new Date(data.checkedAt).toLocaleString('pl-PL') : 'Nie wykonano'}
              </strong>
            </div>
          </div>
          <h3>Uruchomiona aplikacja</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Komponent</th>
                  <th>Wersja</th>
                  <th>Commit</th>
                  <th>Zmiany lokalne</th>
                </tr>
              </thead>
              <tbody>
                {(['backend', 'frontend'] as const).map((key) => {
                  const build = data.local?.[key];
                  return (
                    <tr key={key}>
                      <td>{key === 'backend' ? 'Backend' : 'Frontend'}</td>
                      <td>{build?.version || 'Nieznana'}</td>
                      <td>
                        <code>{build?.revision || 'Nieznany'}</code>
                      </td>
                      <td>
                        {build?.sourceDirty === 'true'
                          ? 'Tak'
                          : build?.sourceDirty === 'false'
                            ? 'Nie'
                            : 'Nieznane'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="backup-facts">
            <div>
              <span>Porównanie z gałęzią</span>
              <strong>{comparisons[data.branchComparison] || comparisons.unknown}</strong>
              <small>{data.branchSha}</small>
            </div>
            <div>
              <span>Najnowsze wydanie</span>
              <strong>{data.release?.tag || 'Nie potwierdzono wydania'}</strong>
            </div>
            <div>
              <span>Porównanie z wydaniem</span>
              <strong>{comparisons[data.releaseComparison] || comparisons.unknown}</strong>
            </div>
          </div>
          {data.release?.notes && (
            <details>
              <summary>Opis wydania</summary>
              <p style={{ whiteSpace: 'pre-wrap' }}>{displayText(data.release.notes)}</p>
            </details>
          )}
        </>
      )}
      <div className="actions backup-actions">
        <button className="secondary-button" disabled={pending} onClick={() => void check()}>
          Sprawdź wersje
        </button>
        <button className="primary-button" disabled title="Instalację wdrożę w kolejnym etapie">
          Zaplanuj aktualizację
        </button>
      </div>
      <p className="muted">
        Różny commit nie oznacza automatycznie nowszego wydania. Brak połączenia, prywatne
        repozytorium i nieznany commit nie potwierdzają aktualności.
      </p>
      <h3>Przygotowany przebieg przyszłego wdrożenia</h3>
      <ol>
        <li>Wykryję opublikowane wydanie i porównam jego commit z uruchomionymi obrazami.</li>
        <li>Uprawniona osoba zatwierdzi konkretną wersję.</li>
        <li>Podczas przerwy wykonam pełną i sprawdzoną kopię danych.</li>
        <li>Pobiorę zweryfikowane obrazy, wykonam migracje i sprawdzę działanie.</li>
        <li>Po błędzie przywrócę poprzednie obrazy i odpowiedni stan danych.</li>
      </ol>
      <p className="muted">
        Szczegóły dalszej implementacji i konfiguracji opisuję w docs/system-updates.md.
      </p>
    </section>
  );
}
