export interface ConfigurationWarning {code:string;departmentId:number;department:string;permission:string;message:string}
export function ConfigurationWarnings({warnings=[]}:{warnings?:ConfigurationWarning[]}){
 if(!warnings.length)return null;
 return <section className="warning-banner" role="status" aria-label="Ostrzeżenia konfiguracji"><strong>Sprawdź dostępność czynności w działach</strong><ul>{warnings.map(w=><li key={w.departmentId+'-'+w.permission}>{w.message}</li>)}</ul></section>;
}
