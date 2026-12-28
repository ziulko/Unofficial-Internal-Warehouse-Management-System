export interface SystemInfo {
  name: string;
  version: string;
  modules: string[];
}

/**
 * Pobieram publiczne informacje o wersji i dostępności API.
 * @param signal sygnał AbortSignal pozwalający przerwać żądanie HTTP
 * @returns Promise z publicznymi informacjami o API
 */
export async function getSystemInfo(signal?: AbortSignal): Promise<SystemInfo> {
  const response = await fetch('/api/v1/system/info', { signal });
  if (!response.ok) {
    throw new Error(`API: ${response.status}`);
  }
  return response.json() as Promise<SystemInfo>;
}

export class ApiError extends Error {
  /**
   * Przygotowuję obiekt ApiError z przekazanych danych i zależności.
   * @param status kod statusu HTTP nieudanego żądania
   * @param message treść komunikatu
   */
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
/**
 * Wykonuję żądanie do API i zamieniam nieudaną odpowiedź na błąd obsługiwany przez interfejs.
 * @param path ścieżka endpointu względem /api/v1
 * @param options opcje wywołania
 * @returns Promise z odpowiedzią API typu T; przy nieudanym żądaniu odrzucam Promise
 */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { ...options, credentials: 'same-origin' });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string; code?: string };
    if (body.code === 'MAINTENANCE') {
      window.dispatchEvent(new Event('session-expired'));
    }
    if (body.code === 'PASSWORD_CHANGE_REQUIRED') {
      window.dispatchEvent(new Event('password-change-required'));
    }
    if (response.status === 401 && path !== '/auth/login') {
      window.dispatchEvent(new Event('session-expired'));
    }
    throw new ApiError(
      response.status,
      body.message ||
        (response.status === 401
          ? 'Nieprawidłowy login lub hasło.'
          : response.status === 403
            ? 'Brak uprawnień. Odśwież stronę i spróbuj ponownie.'
            : 'Nie udało się wykonać operacji. Spróbuj ponownie.'),
    );
  }
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}
/**
 * Pobieram token CSRF i wysyłam żądanie zapisu JSON do API.
 * @param path ścieżka endpointu względem /api/v1
 * @param body dane operacji opisane przez typ unknown
 * @returns Promise z odpowiedzią API typu T; przy nieudanym żądaniu odrzucam Promise
 */
export async function mutate<T>(path: string, body?: unknown): Promise<T> {
  const csrf = await api<{ headerName: string; token: string }>('/auth/csrf');
  return api<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [csrf.headerName]: csrf.token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
