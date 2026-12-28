import { displayText } from '@/lib/displayText';
export interface ConfigurationWarning {
  code: string;
  departmentId: number;
  department: string;
  permission: string;
  message: string;
}
/**
 * Buduję widok ostrzeżeń konfiguracji i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola warnings.
 * @returns elementy React składające się na opisany widok
 */
export function ConfigurationWarnings({ warnings = [] }: { warnings?: ConfigurationWarning[] }) {
  if (!warnings.length) {
    return null;
  }
  return (
    <section className="warning-banner" role="status" aria-label="Ostrzeżenia konfiguracji">
      <strong>Sprawdź dostępność czynności w działach</strong>
      <ul>
        {warnings.map((w) => (
          <li key={w.departmentId + '-' + w.permission}>{displayText(w.message)}</li>
        ))}
      </ul>
    </section>
  );
}
