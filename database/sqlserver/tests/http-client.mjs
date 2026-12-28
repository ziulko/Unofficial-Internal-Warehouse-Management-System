import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
export const config = Object.fromEntries(
  readFileSync(process.env.UIWMS_TEST_ENV_FILE || new URL('../../../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
export const sqlContainer = process.env.UIWMS_TEST_SQL_CONTAINER || 'sqlserver';
export const backendContainer = process.env.UIWMS_TEST_BACKEND_CONTAINER || 'uiwms-auth-test';
export const baseUrl = process.env.UIWMS_TEST_BACKEND_URL || 'http://localhost:18080';
const testUrl = new URL(baseUrl);
if (
  !['localhost', '127.0.0.1'].includes(testUrl.hostname) ||
  testUrl.protocol !== 'http:' ||
  ['80', '8080', '8088', ''].includes(testUrl.port)
) {
  throw new Error('Tests require an isolated loopback backend port.');
}
/**
 * Wykonuję SQL przez sqlcmd w kontenerze testowym, przekazując treść na standardowe wejście.
 * @param statement polecenie SQL
 * @param options opcje wywołania
 * @returns tekst standardowego wyjścia bez zewnętrznych białych znaków; błąd procesu przerywa scenariusz
 */
export function sql(statement, options = {}) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      sqlContainer,
      'sh',
      '-c',
      'export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b ' +
        (options.unlimited ? '-y 0 -w 65535' : '-h -1 -W') +
        ' -d uiwms_schema_test',
    ],
    {
      input: `SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; SET ANSI_WARNINGS ON; SET ARITHABORT ON; SET XACT_ABORT ON; ${statement}`,
      encoding: 'utf8',
    },
  ).trim();
}
export class Client {
  cookies = new Map();
  /**
   * Wykonuję żądanie dotyczące scenariusza testowego.
   * @param path ścieżka pliku lub adres zasobu
   * @param options opcje wywołania
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  async request(path, options = {}) {
    const headers = new Headers(options.headers);
    if (this.cookies.size) {
      headers.set('Cookie', [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; '));
    }
    const response = await fetch(baseUrl + '/api/v1' + path, {
      ...options,
      headers,
      redirect: 'manual',
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const i = pair.indexOf('=');
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: response.status, data, requestId: response.headers.get('X-Request-ID') };
  }
  /**
   * Pobieram CSRF i wysyłam POST z formularzem lub JSON; przy błędzie CSRF zwracam jego odpowiedź bez wysyłania zapisu.
   * @param path ścieżka pliku lub adres zasobu
   * @param body treść żądania
   * @returns Promise z odpowiedzią request zawierającą status i dane, ewentualnie z błędem pobierania CSRF
   */
  async post(path, body) {
    const csrf = await this.request('/auth/csrf');
    if (csrf.status !== 200) {
      return csrf;
    }
    const form = body instanceof URLSearchParams;
    return this.request(path, {
      method: 'POST',
      headers: {
        [csrf.data.headerName]: csrf.data.token,
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      },
      body: form ? body : JSON.stringify(body),
    });
  }
  /**
   * Wysyłam formularz logowania z CSRF przez klienta przechowującego ciasteczka sesji.
   * @param username login konta
   * @param password hasło używane przez tę operację; nie umieszczam go w komentarzach ani logach
   * @returns Promise z odpowiedzią żądania logowania
   */
  async login(username = 'admin', password = config.APP_ADMIN_PASSWORD) {
    return this.post('/auth/login', new URLSearchParams({ username, password }));
  }
}
