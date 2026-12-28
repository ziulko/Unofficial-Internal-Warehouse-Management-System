import { displayText } from '@/lib/displayText';
import { Fragment, useEffect, useState } from 'react';
import { api, mutate } from '@/lib/api';
import { AssignmentContactActions } from './assignmentContactActions';
interface Assignment {
  id: number;
  assetId: number;
  employeeId: number;
  employeeNumber: string;
  employee: string;
  tag: string;
  serialNumber: string | null;
  name: string;
  sku: string;
  issuedAt: string;
  returnedAt: string | null;
  issuedBy: string;
  sector: string | null;
  warehouse: string | null;
  documentNumber: string | null;
  currentDeviceStatus: string;
  hasSnapshot: boolean | number;
  hasDifferences: boolean | number;
  comment?: string | null;
}
interface Page {
  items: Assignment[];
  total: number;
  pageSize: number;
  summary: { active: number; returned: number; withDifferences: number; total: number };
}
interface Item {
  itemId: number;
  name: string;
  issued: number;
  returned: number | null;
  missingAtReturn: number | null;
  consumable: boolean;
  serialNumber: string | null;
  currentGood: number | null;
  currentExpected: number | null;
  source: string;
}
interface Detail {
  assignment: Assignment;
  items: Item[];
}
/**
 * Formatuję termin narzędzia w Europe/Warsaw; brak strefy w wejściu traktuję jako UTC.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns polski opis daty i godziny albo Brak danych dla pustej wartości
 */
function date(value: string | null) {
  return value
    ? new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + 'Z').toLocaleString('pl-PL', {
        timeZone: 'Europe/Warsaw',
      })
    : 'Brak danych';
}
/**
 * Dobieram etykietę wydania na podstawie daty zwrotu i informacji o różnicach.
 * @param a pierwszy porównywany obiekt lub profil wykonawcy
 * @returns U pracownika bez daty zwrotu, Zwrócone z różnicami przy brakach albo Zwrócone
 */
function state(a: Assignment) {
  return !a.returnedAt ? 'U pracownika' : a.hasDifferences ? 'Zwrócone z różnicami' : 'Zwrócone';
}
/**
 * Buduję widok narzędzi wydanych pracownikom i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola employeeId, locationId.
 * @returns elementy React składające się na opisany widok
 */
export function ToolAssignments({
  employeeId,
  locationId,
}: {
  employeeId?: number;
  locationId?: string;
}) {
  const [contactBusy, setContactBusy] = useState(false),
    [contactNotice, setContactNotice] = useState('');
  const [requests] = useState(() => new Map<string, string>());
  /**
   * Wysyłam wybrany rodzaj przypomnienia do odbiorcy narzędzi.
   * @param id identyfikator zasobu objętego operacją narzędzi wydanych pracownikom
   * @param message treść komunikatu
   * @returns Promise zakończenia operacji
   */
  async function contact(id: number, message: boolean) {
    const key = id + ':' + message;
    const nonce = requests.get(key) || crypto.randomUUID();
    requests.set(key, nonce);
    setContactBusy(true);
    setContactNotice('');
    try {
      if (message) {
        const result = await AssignmentContactActions.openConversation(id, nonce);
        requests.delete(key);
        window.dispatchEvent(new CustomEvent('open-chat-channel', { detail: result.channelId }));
      } else {
        await AssignmentContactActions.sendNotification(id, nonce);
        requests.delete(key);
        setContactNotice('Powiadomienie zostało wysłane.');
        window.dispatchEvent(new Event('notifications-updated'));
      }
    } catch (e) {
      setContactNotice(e instanceof Error ? e.message : 'Nie udało się wysłać przypomnienia.');
    } finally {
      setContactBusy(false);
    }
  }
  const [recipients, setRecipients] = useState<Map<number, string>>(() => new Map()),
    [bulkBusy, setBulkBusy] = useState(false),
    [bulkKind, setBulkKind] = useState<'NOTIFICATION' | 'MESSAGE'>('NOTIFICATION'),
    [bulkResults, setBulkResults] = useState<
      { employeeId: number; sent: boolean; message: string }[]
    >([]),
    [bulkError, setBulkError] = useState(''),
    [bulkRequest, setBulkRequest] = useState<string | null>(null);
  /**
   * Zmieniam zaznaczenie odbiorcy zbiorowego przypomnienia.
   * @param id identyfikator zasobu objętego operacją narzędzi wydanych pracownikom
   * @param name nazwa elementu
   * @param checked stan zaznaczenia pola
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function toggleRecipient(id: number, name: string, checked: boolean) {
    setRecipients((old) => {
      const next = new Map(old);
      if (checked) {
        next.set(id, name);
      } else {
        next.delete(id);
      }
      return next;
    });
    setBulkRequest(null);
    setBulkResults([]);
    setBulkError('');
  }
  /**
   * Wysyłam zbiorowe przypomnienia, zachowując oddzielny zakres danych każdego odbiorcy.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function bulkSend() {
    const requestId = bulkRequest || crypto.randomUUID();
    setBulkRequest(requestId);
    setBulkBusy(true);
    setBulkError('');
    setBulkResults([]);
    try {
      const result = await mutate<{
        results: { employeeId: number; sent: boolean; message: string }[];
      }>('/inventory/assignments/reminders', {
        locationId: Number(locationId),
        employeeIds: [...recipients.keys()],
        kind: bulkKind,
        requestId,
      });
      setBulkResults(result.results);
      window.dispatchEvent(new Event('notifications-updated'));
    } catch (e) {
      setBulkError(
        e instanceof Error
          ? e.message
          : 'Nie udało się wysłać przypomnień. Ponów z tym samym wyborem.',
      );
    } finally {
      setBulkBusy(false);
    }
  }
  const warehouse = employeeId === undefined;
  const [data, setData] = useState<Page | null>(null),
    [q, setQ] = useState(''),
    [status, setStatus] = useState(warehouse ? 'OPEN' : 'ALL'),
    [page, setPage] = useState(0),
    [selected, setSelected] = useState<number | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [detailError, setDetailError] = useState(''),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setSelected(null);
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({
        q,
        status,
        page: String(page),
        ...(warehouse ? { locationId: locationId || '' } : {}),
      });
      api<Page>(
        (warehouse ? '/inventory/assignments' : '/employees/' + employeeId + '/tools') +
          '?' +
          query,
      )
        .then((d) => {
          if (active) {
            setData(d);
          }
        })
        .catch((e) => {
          if (active) {
            setData(null);
            setError(e.message);
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [employeeId, locationId, q, status, page, revision, warehouse]);
  useEffect(() => {
    let active = true;
    setDetail(null);
    setDetailError('');
    if (selected !== null) {
      api<Detail>('/inventory/assignments/' + selected)
        .then((d) => {
          if (active) {
            setDetail(d);
          }
        })
        .catch((e) => {
          if (active) {
            setDetailError(e.message);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [selected]);
  return (
    <section className="panel tool-assignments">
      <div className="section-heading">
        <h2>{warehouse ? 'Komu wydano narzędzia' : 'Narzędzia pracownika'}</h2>
        <button
          className="secondary-button"
          disabled={loading}
          onClick={() => setRevision((r) => r + 1)}
        >
          Odśwież wykaz
        </button>
      </div>
      <p className="muted">
        {warehouse
          ? 'Wydania z wybranego sektora - odbiorcy, terminy i rozliczenia zestawów.'
          : 'Bieżące i historyczne przekazania urządzeń ze wszystkich magazynów.'}{' '}
        Braki przy zwrocie są zapisem historycznym; bieżące uzupełnienia widać osobno w stanie
        zestawu.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {displayText(error)}
        </p>
      )}
      {data && (
        <div className="assignment-summary" aria-label="Podsumowanie wydań">
          <div>
            <strong>{data.summary.active}</strong>
            <span>U pracownika{warehouse ? ' / pracowników' : ''}</span>
          </div>
          <div>
            <strong>{data.summary.returned}</strong>
            <span>Zakończone zwrotem</span>
          </div>
          <div>
            <strong>{data.summary.withDifferences}</strong>
            <span>Zwroty z różnicami w historii</span>
          </div>
        </div>
      )}
      <div className="form-grid assignment-filters">
        <label>
          Szukaj w wydaniach
          <input
            type="search"
            maxLength={200}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder={displayText(
              warehouse
                ? 'Pracownik, numer pracownika, narzędzie, SN…'
                : 'Narzędzie, numer ewidencyjny, SN, magazyn…',
            )}
          />
        </label>
        <label>
          Stan wydania
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            <option value="OPEN">U pracownika - niezwrócone</option>
            <option value="ALL">Wszystkie wydania</option>
            <option value="RETURNED">Zwrócone</option>
            <option value="DIFFERENCES">Zwroty z różnicami</option>
          </select>
        </label>
      </div>
      {warehouse && (
        <section className="bulk-reminders" aria-label="Zbiorowe przypomnienia">
          <div className="section-heading">
            <h3>Zbiorowe przypomnienia</h3>
            <span>Wybrano {recipients.size} / 100 pracowników</span>
          </div>
          <p className="muted">
            Zaznacz osoby przy otwartych wydaniach. Każda otrzyma jedno przypomnienie i wyłącznie
            listę swoich narzędzi z tego sektora. Wybór zachowujemy między stronami.
          </p>
          <div className="actions">
            <button
              className="secondary-button"
              disabled={bulkBusy || loading || !data?.items.some((a) => !a.returnedAt)}
              onClick={() => {
                const visible = [
                  ...new Map(
                    data?.items
                      .filter((a) => !a.returnedAt)
                      .map((a) => [a.employeeId, a.employee]) || [],
                  ),
                ];
                setRecipients((old) => new Map([...old, ...visible].slice(0, 100)));
                setBulkRequest(null);
                setBulkResults([]);
              }}
            >
              Zaznacz osoby z tej strony
            </button>
            <button
              className="secondary-button"
              disabled={bulkBusy || recipients.size === 0}
              onClick={() => {
                setRecipients(new Map());
                setBulkRequest(null);
                setBulkResults([]);
              }}
            >
              Wyczyść wybór
            </button>
            <label>
              Kanał przypomnienia
              <select
                disabled={bulkBusy}
                value={bulkKind}
                onChange={(e) => {
                  setBulkKind(e.target.value as 'NOTIFICATION' | 'MESSAGE');
                  setBulkRequest(null);
                  setBulkResults([]);
                }}
              >
                <option value="NOTIFICATION">Powiadomienie</option>
                <option value="MESSAGE">Wiadomość w czacie z listą narzędzi</option>
              </select>
            </label>
            <button
              className="primary-button"
              disabled={bulkBusy || recipients.size === 0}
              onClick={() => void bulkSend()}
            >
              {bulkBusy ? 'Wysyłanie…' : 'Wyślij do zaznaczonych'}
            </button>
          </div>
          {recipients.size > 0 && (
            <div className="bulk-recipient-chips">
              {[...recipients].map(([id, name]) => (
                <button
                  key={id}
                  disabled={bulkBusy}
                  onClick={() => toggleRecipient(id, name, false)}
                  aria-label={displayText('Usuń z wyboru ' + name + ' ID ' + id)}
                >
                  {displayText(name)} · {id} ×
                </button>
              ))}
            </div>
          )}
          {bulkError && (
            <p role="alert" className="form-error">
              {bulkError}
            </p>
          )}
          {bulkResults.length > 0 && (
            <div role="status">
              <p>
                Wysłano: {bulkResults.filter((r) => r.sent).length} · Nie wysłano:{' '}
                {bulkResults.filter((r) => !r.sent).length}. Ponowienie tego samego wyboru nie
                duplikuje udanych przypomnień.
              </p>
              <ul>
                {bulkResults.map((r) => (
                  <li key={r.employeeId} className={r.sent ? '' : 'attention-text'}>
                    {recipients.get(r.employeeId) || r.employeeId}: {displayText(r.message)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      {loading ? (
        <p role="status">Ładowanie wydań…</p>
      ) : (
        data && (
          <>
            {data.items.length === 0 ? (
              <p className="empty-state">Brak wydań spełniających wybrane kryteria.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {warehouse && <th>Pracownik</th>}
                      <th>Urządzenie</th>
                      <th>Wydanie</th>
                      <th>Zwrot / status</th>
                      <th>Magazyn / sektor</th>
                      <th>Szczegóły</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((a) => (
                      <Fragment key={a.id}>
                        <tr>
                          {warehouse && (
                            <td>
                              {!a.returnedAt && (
                                <label className="assignment-select">
                                  <input
                                    type="checkbox"
                                    aria-label={displayText(
                                      'Zaznacz pracownika ' +
                                        a.employee +
                                        ' ID ' +
                                        a.employeeId +
                                        ' przy ' +
                                        a.tag,
                                    )}
                                    checked={recipients.has(a.employeeId)}
                                    disabled={
                                      bulkBusy ||
                                      (!recipients.has(a.employeeId) && recipients.size >= 100)
                                    }
                                    onChange={(e) =>
                                      toggleRecipient(a.employeeId, a.employee, e.target.checked)
                                    }
                                  />
                                  Wybierz osobę
                                </label>
                              )}
                              <strong>{a.employee}</strong>
                              <small>
                                {a.employeeNumber} · ID {a.employeeId}
                              </small>
                            </td>
                          )}
                          <td>
                            <strong>{a.tag}</strong>
                            <span className="assignment-device-name">{displayText(a.name)}</span>
                            <small>
                              {a.sku} · SN: {a.serialNumber || 'nie podano'}
                            </small>
                          </td>
                          <td>
                            {date(a.issuedAt)}
                            <small>
                              {a.issuedBy} · {a.documentNumber || 'Wydanie pojedyncze'}
                            </small>
                          </td>
                          <td>
                            <span className={a.hasDifferences ? 'kit-attention' : ''}>
                              {a.hasDifferences ? '● ' : ''}
                              {state(a)}
                            </span>
                            <small>
                              {a.returnedAt
                                ? date(a.returnedAt)
                                : 'Urządzenie nie zostało jeszcze oddane'}
                            </small>
                          </td>
                          <td>
                            {a.warehouse || 'Brak danych'}
                            <small>{a.sector || 'Brak sektora'}</small>
                          </td>
                          <td>
                            <button
                              className="secondary-button assignment-details-button"
                              aria-expanded={selected === a.id}
                              onClick={() => setSelected((old) => (old === a.id ? null : a.id))}
                            >
                              {selected === a.id ? 'Zwiń szczegóły' : 'Szczegóły zestawu'}
                            </button>
                          </td>
                        </tr>
                        {selected === a.id && (
                          <tr>
                            <td colSpan={warehouse ? 6 : 5}>
                              <div className="assignment-detail">
                                {detailError ? (
                                  <p className="form-error" role="alert">
                                    {detailError}
                                  </p>
                                ) : !detail ? (
                                  <p role="status">Ładowanie przekazanego zestawu…</p>
                                ) : (
                                  <>
                                    <h3>
                                      {a.tag} - {a.employee}
                                    </h3>
                                    {detail.assignment.comment && (
                                      <p>{displayText(detail.assignment.comment)}</p>
                                    )}
                                    {detail.items.length === 0 ? (
                                      <p className="warning-banner">
                                        Starsze wydanie nie ma zapisanej listy elementów. Nie
                                        odtwarzamy jej na podstawie obecnego wyposażenia.
                                      </p>
                                    ) : (
                                      <>
                                        <div className="table-scroll">
                                          <table>
                                            <thead>
                                              <tr>
                                                <th>Przekazany element</th>
                                                <th>Wydano</th>
                                                <th>
                                                  {a.returnedAt
                                                    ? 'Zwrócono sprawne'
                                                    : 'U pracownika'}
                                                </th>
                                                <th>Brak przy zwrocie</th>
                                                {a.returnedAt && (
                                                  <th>Teraz sprawne w zestawie urządzenia</th>
                                                )}
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {detail.items.map((i) => (
                                                <tr key={i.itemId}>
                                                  <td>
                                                    {displayText(i.name)}
                                                    <small>
                                                      {i.consumable
                                                        ? 'Zużywalne - brak nie wymaga zwrotu'
                                                        : 'Zwrotne'}
                                                      {i.serialNumber
                                                        ? ' · SN ' + i.serialNumber
                                                        : ''}
                                                    </small>
                                                  </td>
                                                  <td>
                                                    {i.issued}
                                                    {i.issued === 0 && <small>Nie wydano</small>}
                                                  </td>
                                                  <td>
                                                    {a.returnedAt
                                                      ? (i.returned ?? 'Brak kontroli ilościowej')
                                                      : i.issued}
                                                  </td>
                                                  <td>
                                                    {!a.returnedAt ? (
                                                      'Zwrot jeszcze nie nastąpił'
                                                    ) : i.missingAtReturn === null ? (
                                                      'Nie ustalono'
                                                    ) : (
                                                      <span
                                                        className={
                                                          i.missingAtReturn > 0 && !i.consumable
                                                            ? 'kit-attention'
                                                            : ''
                                                        }
                                                      >
                                                        {i.missingAtReturn}
                                                        {i.consumable ? ' · zużywalne' : ''}
                                                      </span>
                                                    )}
                                                  </td>
                                                  {a.returnedAt && (
                                                    <td>
                                                      {i.currentGood ?? 'Brak danych'} /{' '}
                                                      {i.currentExpected ?? 'Brak danych'}
                                                    </td>
                                                  )}
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                        {detail.items.some((i) => i.source === 'DECLARED') && (
                                          <p className="muted">
                                            Ilości zwrotu wynikają z dawnego potwierdzenia
                                            kompletności, bez osobnej listy kontrolnej.
                                          </p>
                                        )}
                                        <p className="muted">
                                          Aktualny stan urządzenia:{' '}
                                          {detail.assignment.currentDeviceStatus === 'SERVICE'
                                            ? 'wymaga uwagi'
                                            : detail.assignment.currentDeviceStatus === 'ISSUED'
                                              ? 'wydane (może dotyczyć kolejnego przekazania)'
                                              : detail.assignment.currentDeviceStatus ===
                                                  'AVAILABLE'
                                                ? 'dostępne'
                                                : detail.assignment.currentDeviceStatus}
                                          . Stan urządzenia nie zmienia historycznego rozliczenia
                                          tego wydania.
                                        </p>
                                      </>
                                    )}
                                    {warehouse && (
                                      <div className="assignment-contact">
                                        <h4>Kontakt z odbiorcą</h4>
                                        <p className="muted">
                                          Przypomnienie obejmuje niezwrócone narzędzia tego
                                          pracownika z wybranego sektora. Wiadomość zawiera ich
                                          listę z datami i zestawami. E-mail w przygotowaniu.
                                        </p>
                                        {contactNotice && <p role="status">{contactNotice}</p>}
                                        <div className="actions">
                                          <button
                                            className="secondary-button"
                                            disabled={contactBusy || !!a.returnedAt}
                                            onClick={() => void contact(a.id, false)}
                                          >
                                            Wyślij powiadomienie
                                          </button>
                                          <button
                                            className="secondary-button"
                                            disabled={contactBusy || !!a.returnedAt}
                                            onClick={() => void contact(a.id, true)}
                                          >
                                            Wyślij przypomnienie w czacie
                                          </button>
                                          <button
                                            className="secondary-button"
                                            disabled
                                            onClick={() => AssignmentContactActions.sendEmail(a.id)}
                                          >
                                            Wyślij e-mail
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="actions assignment-pagination">
              <button
                className="secondary-button"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                Poprzednie wydania
              </button>
              <span>
                Strona {page + 1} · Wyniki: {data.total}
              </span>
              <button
                className="secondary-button"
                disabled={(page + 1) * data.pageSize >= data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                Następne wydania
              </button>
            </div>
          </>
        )
      )}
    </section>
  );
}
