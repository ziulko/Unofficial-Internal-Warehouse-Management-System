import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate, ApiError } from '@/lib/api';
import { date } from './employees';
interface Source {
  id: number;
  departmentId: number;
  name: string;
  department: string;
  employees: number;
}
interface Target {
  id: number;
  departmentId: number;
  name: string;
}
interface Candidate {
  employeeId: number;
  assignmentId: number;
  employeeNumber: string;
  name: string;
  version: string;
  validFrom: string;
  validTo: string | null;
  eligible: boolean;
}
interface CandidatePage {
  items: Candidate[];
  total: number;
  page: number;
  pageSize: number;
}
interface Preview {
  token: string;
  sourcePosition: string;
  targetPosition: string;
  department: string;
  effectiveFrom: string;
  employees: {
    employeeId: number;
    assignmentId: number;
    employeeNumber: string;
    name: string;
    previousFrom: string;
    previousTo: string | null;
    targetTo: string | null;
    correction: boolean;
  }[];
}
/**
 * Wyznaczam bieżący dzień w strefie Europe/Warsaw.
 * Nie przyjmuję argumentów.
 * @returns dzisiejsza data YYYY-MM-DD
 */
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
/**
 * Buduję widok zbiorowego przenoszenia pracowników i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola onCancel, onSaved.
 * @returns elementy React składające się na opisany widok
 */
export function BulkPositionTransfer({
  onCancel,
  onSaved,
}: {
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [options, setOptions] = useState<{ sources: Source[]; targets: Target[] } | null>(null),
    [source, setSource] = useState(''),
    [target, setTarget] = useState(''),
    [effective, setEffective] = useState(today()),
    [data, setData] = useState<CandidatePage | null>(null),
    [selected, setSelected] = useState<Map<number, Candidate>>(new Map()),
    [page, setPage] = useState(0),
    [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [revision, setRevision] = useState(0),
    [preview, setPreview] = useState<Preview | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false),
    [pending, setPending] = useState(false);
  const previewPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    let active = true;
    api<{ sources: Source[]; targets: Target[] }>('/employees/bulk-position-transfers/options')
      .then((o) => {
        if (active) {
          setOptions(o);
          setSource(String(o.sources[0]?.id || ''));
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!source) {
      return;
    }
    let active = true;
    setLoading(true);
    api<CandidatePage>(
      `/employees/bulk-position-transfers/candidates?sourcePositionId=${source}&page=${page}&q=${encodeURIComponent(query)}`,
    )
      .then((d) => {
        if (active) {
          setData(d);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [source, page, query, revision]);
  useEffect(() => {
    if (preview) {
      previewPanel.current?.focus();
    }
  }, [preview]);
  const sourceRow = options?.sources.find((s) => s.id === Number(source));
  const targets = options?.targets.filter((t) => t.departmentId === sourceRow?.departmentId) || [];
  /**
   * Wybieram wpis i wczytuję dane potrzebne do jego obsługi.
   * @param row wiersz lub jego indeks
   * @param checked stan zaznaczenia pola
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function choose(row: Candidate, checked: boolean) {
    setPreview(null);
    setError('');
    setSelected((current) => {
      const next = new Map(current);
      if (checked) {
        if (next.size >= 100) {
          setError('Jedna operacja może obejmować najwyżej 100 osób.');
          return current;
        }
        next.set(row.employeeId, row);
      } else {
        next.delete(row.employeeId);
      }
      return next;
    });
  }
  /**
   * Przygotowuję treść żądania zbiorowego przenoszenia pracowników.
   * Nie przyjmuję argumentów.
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  function body() {
    return {
      sourcePositionId: Number(source),
      targetPositionId: Number(target),
      effectiveFrom: effective,
      employees: [...selected.values()].map((e) => ({
        employeeId: e.employeeId,
        assignmentId: e.assignmentId,
        expectedVersion: e.version,
      })),
    };
  }
  /**
   * Przygotowuję dane do sprawdzenia zbiorowego przenoszenia pracowników.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function review(event: FormEvent) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      setPreview(await mutate<Preview>('/employees/bulk-position-transfers/preview', body()));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się przygotować podsumowania.');
      if (e instanceof ApiError && e.status === 409) {
        setSelected(new Map());
        setRevision((r) => r + 1);
      }
    } finally {
      setPending(false);
    }
  }
  /**
   * Zapisuję zmiany zbiorowego przenoszenia pracowników.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function save() {
    if (!preview) {
      return;
    }
    setPending(true);
    setError('');
    try {
      const result = await mutate<{ batchId: string; transferred: number; effectiveFrom: string }>(
        '/employees/bulk-position-transfers',
        { ...body(), previewToken: preview.token },
      );
      onSaved(
        `Zapisano zbiorowe przeniesienie: ${result.transferred} osób, obowiązuje od ${date(result.effectiveFrom)}. Numer operacji: ${result.batchId}.` +
          (result.effectiveFrom > today()
            ? ' Do tej daty obecne przypisania i żółte oznaczenia pozostają.'
            : ''),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
      setPreview(null);
      if (e instanceof ApiError && e.status === 409) {
        setSelected(new Map());
        setRevision((r) => r + 1);
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel bulk-transfer">
      <div className="section-heading">
        <h2>Zbiorowe przeniesienie ze stanowiska dezaktywowanego</h2>
        <button type="button" className="secondary-button" disabled={pending} onClick={onCancel}>
          Wróć do pracowników
        </button>
      </div>
      <p className="muted">
        Wybierz osoby z jednego stanowiska źródłowego i aktywne stanowisko w tym samym dziale. Umowy
        i wynagrodzenia pozostają bez zmian. Maksymalnie 100 osób w jednej operacji.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {displayText(error)}
        </p>
      )}
      {!options ? (
        <p>Ładowanie stanowisk…</p>
      ) : options.sources.length === 0 ? (
        <p className="empty-state">
          Brak aktualnie zatrudnionych osób przypisanych do dezaktywowanych stanowisk w aktywnych
          działach.
        </p>
      ) : (
        <form onSubmit={review}>
          <fieldset disabled={pending}>
            <div className="form-grid">
              <label>
                Stanowisko źródłowe
                <select
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value);
                    setTarget('');
                    setPage(0);
                    setSearch('');
                    setQuery('');
                    setSelected(new Map());
                    setPreview(null);
                    setData(null);
                    setError('');
                  }}
                >
                  {options.sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {displayText(s.department)} / {displayText(s.name)} · liczba osób:{' '}
                      {s.employees}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Docelowe stanowisko *
                <select
                  required
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setPreview(null);
                  }}
                >
                  <option value="">Wybierz aktywne stanowisko</option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {displayText(t.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Obowiązuje od *
                <input
                  type="date"
                  required
                  value={effective}
                  onChange={(e) => {
                    setEffective(e.target.value);
                    setPreview(null);
                  }}
                />
              </label>
              <p className="muted">
                Przeniesienie musi mieścić się w obecnym przypisaniu i okresie zatrudnienia każdej
                osoby. Dotychczasowe stanowisko zakończy się dzień wcześniej; ta sama data początku
                oznacza korektę zachowaną w historii.
              </p>
            </div>
            {targets.length === 0 && (
              <p className="warning-banner">
                Brak aktywnego stanowiska docelowego w tym dziale. Najpierw dodaj lub przywróć
                stanowisko w zakładce Mój dział.
              </p>
            )}
            <label className="role-label">
              Szukaj osoby do przeniesienia
              <input
                type="search"
                value={search}
                maxLength={300}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Imię, nazwisko, ID, numer lub e-mail"
              />
            </label>
            <div className="section-heading">
              <p>
                Wybrano: <strong>{selected.size} / 100</strong> · Wybór pozostaje po zmianie strony.
              </p>
              <div className="position-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={loading || !data?.items.some((e) => e.eligible) || selected.size >= 100}
                  onClick={() => {
                    setPreview(null);
                    setSelected((current) => {
                      const next = new Map(current);
                      for (const row of data?.items || []) {
                        if (row.eligible && next.size < 100) {
                          next.set(row.employeeId, row);
                        }
                      }
                      return next;
                    });
                  }}
                >
                  Zaznacz stronę
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={!selected.size}
                  onClick={() => {
                    setSelected(new Map());
                    setPreview(null);
                  }}
                >
                  Wyczyść wybór
                </button>
              </div>
            </div>
            {loading ? (
              <p role="status">Ładowanie osób…</p>
            ) : (
              data && (
                <>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Wybór</th>
                          <th>Pracownik</th>
                          <th>Obecne przypisanie</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((e) => (
                          <tr key={e.employeeId}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={displayText(`Przenieś: ${e.name}`)}
                                checked={selected.has(e.employeeId)}
                                disabled={
                                  !e.eligible ||
                                  (!selected.has(e.employeeId) && selected.size >= 100)
                                }
                                onChange={(event) => choose(e, event.target.checked)}
                              />
                            </td>
                            <td>
                              <strong>{displayText(e.name)}</strong>
                              <small>
                                {e.employeeNumber} · ID {e.employeeId}
                              </small>
                              {!e.eligible && (
                                <small className="attention-text">
                                  Kilka bieżących przypisań do tego stanowiska - sprawdź
                                  indywidualny profil.
                                </small>
                              )}
                            </td>
                            <td>
                              {date(e.validFrom)} -{' '}
                              {e.validTo ? date(e.validTo) : 'bez daty zakończenia'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {data.items.length === 0 && (
                    <p className="empty-state">Brak osób pasujących do wyszukiwania.</p>
                  )}
                  <div className="pagination">
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={page === 0}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Poprzednia strona osób
                    </button>
                    <span>
                      Strona {page + 1} · Wyniki: {data.total}
                    </span>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={(page + 1) * data.pageSize >= data.total}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Następna strona osób
                    </button>
                  </div>
                </>
              )
            )}
            <div className="actions">
              <button
                className="primary-button"
                disabled={!selected.size || !target || !effective || loading}
              >
                Sprawdź przeniesienie
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {preview && (
        <section
          ref={previewPanel}
          tabIndex={-1}
          className="bulk-preview"
          aria-label="Podsumowanie zbiorowego przeniesienia"
        >
          <h3>Podsumowanie - liczba osób: {displayText(preview.employees.length)}</h3>
          <p>
            <strong>
              {displayText(preview.sourcePosition)} → {displayText(preview.targetPosition)}
            </strong>{' '}
            · {displayText(preview.department)} · obowiązuje od{' '}
            {displayText(date(preview.effectiveFrom))}
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pracownik</th>
                  <th>Sposób zapisu</th>
                  <th>Nowe przypisanie do</th>
                </tr>
              </thead>
              <tbody>
                {preview.employees.map((e) => (
                  <tr key={e.employeeId}>
                    <td>
                      {displayText(e.name)}
                      <small>
                        {e.employeeNumber} · ID {e.employeeId}
                      </small>
                    </td>
                    <td>
                      {e.correction
                        ? 'Korekta stanowiska od początku przypisania'
                        : 'Dotychczasowe przypisanie zakończone dzień wcześniej'}
                    </td>
                    <td>{e.targetTo ? date(e.targetTo) : 'Bez daty zakończenia'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">
            Zapis obejmie wszystkie wymienione osoby albo żadną. Historia każdej osoby zapisze
            autora, czas, poprzednie i nowe stanowisko oraz datę obowiązywania. Istniejące
            późniejsze zmiany pozostaną zachowane.
          </p>
          <div className="actions">
            <button
              className="secondary-button"
              disabled={pending}
              onClick={() => setPreview(null)}
            >
              Wróć do wyboru
            </button>
            <button className="primary-button" disabled={pending} onClick={save}>
              {pending ? 'Przenoszenie…' : 'Potwierdź przeniesienie wszystkich'}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
