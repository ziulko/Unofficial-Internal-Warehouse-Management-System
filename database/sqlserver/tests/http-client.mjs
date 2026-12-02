import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
export const config = Object.fromEntries(readFileSync(new URL('../../../.env', import.meta.url), 'utf8').split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => { const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)]; }));
export function sql(statement) {
  return execFileSync('docker', ['exec', '-i', 'sqlserver', 'sh', '-c', 'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d uiwms_schema_test'], {
    input: `SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; SET ANSI_WARNINGS ON; SET ARITHABORT ON; SET XACT_ABORT ON; ${statement}`, encoding: 'utf8',
  }).trim();
}
export class Client {
  cookies = new Map();
  async request(path, options = {}) {
    const headers = new Headers(options.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; '));
    const response = await fetch('http://localhost:18080/api/v1' + path, { ...options, headers, redirect: 'manual' });
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(';')[0]; const i = pair.indexOf('='); this.cookies.set(pair.slice(0, i), pair.slice(i + 1)); }
    const text = await response.text(); let data; try { data = JSON.parse(text); } catch { data = null; }
    return { status: response.status, data };
  }
  async post(path, body) {
    const csrf = await this.request('/auth/csrf');
    if (csrf.status !== 200) return csrf;
    const form = body instanceof URLSearchParams;
    return this.request(path, { method: 'POST', headers: { [csrf.data.headerName]: csrf.data.token, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }, body: form ? body : JSON.stringify(body) });
  }
  async login(username = 'admin', password = config.APP_ADMIN_PASSWORD) { return this.post('/auth/login', new URLSearchParams({ username, password })); }
}
