import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Item {
  id: number;
  name: string;
  expectedQuantity: number;
  goodQuantity: number;
  consumable: boolean;
  serialNumber: string | null;
}
interface Event {
  action: string;
  note: string;
  actor: string;
  createdAt: string;
  beforeJson?: string | null;
  afterJson?: string | null;
}
interface Detail {
  issueHistory: {
    id: number;
    createdAt: string;
    recipient: string;
    actor: string;
    comment: string | null;
    kitJson: string;
  }[];
  comparisons: {
    comparisonJson: string;
    comment: string | null;
    createdAt: string;
    actor: string;
  }[];
  asset: {
    id: number;
    asset_tag: string;
    serial_number: string | null;
    name: string;
    status: string;
    version: string;
  };
  items: Item[];
  events: Event[];
  movements: Event[];
}
const actions: Record<string, string> = {
  ADD: 'Dodano element zestawu',
  INSPECT: 'Kontrola / braki / uszkodzenia',
  RETURN: 'Oddano brakujący element',
  REPLACE: 'Uzupełniono nowym elementem',
  ISSUE: 'Wydanie urządzenia',
  RECEIPT: 'Przyjęcie urządzenia',
  DEVICE_RETURN: 'Zwrot urządzenia do magazynu',
};
/**
 * Formatuję termin narzędzia w Europe/Warsaw; brak strefy w wejściu traktuję jako UTC.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns polski opis daty i godziny
 */
function date(value: string) {
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + 'Z').toLocaleString(
    'pl-PL',
    { timeZone: 'Europe/Warsaw' },
  );
}
/**
 * Odczytuję zapisany JSON elementu zestawu i składam opis jego stanu oraz opcjonalnego numeru seryjnego.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns nazwa z ilością sprawną i oczekiwaną oraz opcjonalnym SN; Brak danych przy braku lub niepoprawnym JSON
 */
function state(value: string | null | undefined) {
  if (!value) {
    return 'Brak danych';
  }
  try {
    const p = JSON.parse(value);
    return `${p.name}: sprawne ${p.goodQuantity}/${p.expectedQuantity}${p.serialNumber ? ' · SN ' + p.serialNumber : ''}`;
  } catch {
    return 'Brak danych';
  }
}
/**
 * Buduję widok wyposażenia egzemplarza narzędzia i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola assetId, canManage, onClose, onChanged.
 * @returns elementy React składające się na opisany widok
 */
export function AssetKitProfile({
  assetId,
  canManage,
  onClose,
  onChanged,
}: {
  assetId: number;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    nonce = useRef<string | null>(null);
  const [data, setData] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<Item | null>(null),
    [adding, setAdding] = useState(false),
    [action, setAction] = useState('INSPECT'),
    [quantity, setQuantity] = useState('0'),
    [name, setName] = useState(''),
    [expected, setExpected] = useState('1'),
    [serial, setSerial] = useState(''),
    [note, setNote] = useState(''),
    [consumable, setConsumable] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  useEffect(() => {
    let active = true;
    api<Detail>('/inventory/assets/' + assetId + '/kit')
      .then((d) => {
        if (active) {
          setData(d);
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
  }, [assetId]);
  useEffect(() => {
    nonce.current = null;
  }, [selected, adding, action, quantity, name, expected, serial, note, consumable]);
  /**
   * Przygotowuję stan początkowy wyposażenia egzemplarza narzędzia.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function initialize() {
    setBusy(true);
    setError('');
    try {
      setData(await mutate<Detail>('/inventory/assets/' + assetId + '/kit/initialize', {}));
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się odczytać zestawu.');
    } finally {
      setBusy(false);
    }
  }
  /**
   * Zapisuję zmiany wyposażenia egzemplarza narzędzia.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!data) {
      return;
    }
    setBusy(true);
    setError('');
    nonce.current ??= crypto.randomUUID();
    try {
      setData(
        await mutate<Detail>('/inventory/assets/' + assetId + '/kit', {
          requestId: nonce.current,
          expectedVersion: data.asset.version,
          itemId: adding ? null : selected?.id,
          action: adding ? 'ADD' : action,
          name: adding ? name : null,
          expectedQuantity: adding ? Number(expected) : null,
          goodQuantity: Number(quantity),
          consumable,
          serialNumber: serial || null,
          note,
        }),
      );
      setSelected(null);
      setAdding(false);
      setNotice('Zapisano stan zestawu i historię urządzenia.');
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="inventory-product-dialog"
      aria-labelledby="asset-kit-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) {
          onClose();
        }
      }}
    >
      <div className="inventory-product-dialog-header">
        <h2 id="asset-kit-title">Urządzenie - zestaw i historia</h2>
        <button className="secondary-button" disabled={busy} onClick={onClose}>
          Zamknij kartę urządzenia
        </button>
      </div>
      <section className="panel">
        {error && (
          <p role="alert" className="form-error">
            {displayText(error)}
          </p>
        )}
        {notice && (
          <p role="status" className="form-success">
            {displayText(notice)}
          </p>
        )}
        {!data ? (
          <p>Ładowanie urządzenia…</p>
        ) : (
          <>
            <h3>{displayText(data.asset.name)}</h3>
            <p>
              Numer ewidencyjny: <strong>{data.asset.asset_tag}</strong> · ID: {data.asset.id} · SN:{' '}
              <strong>{data.asset.serial_number || 'nie podano'}</strong>
            </p>
            <p className="muted">
              {data.asset.status === 'ISSUED'
                ? 'Wydane pracownikowi'
                : data.asset.status === 'SERVICE'
                  ? 'W magazynie - wymaga uwagi'
                  : data.asset.status === 'AVAILABLE'
                    ? 'W magazynie - dostępne'
                    : data.asset.status}
            </p>
            {(data.asset.status === 'SERVICE' ||
              data.items.some((i) => !i.consumable && i.goodQuantity < i.expectedQuantity)) && (
              <p className="warning-banner" role="status">
                Urządzenie lub zestaw wymaga uwagi. Brakujące i uszkodzone elementy zwrotne
                wykluczają ponowne wydanie.
              </p>
            )}
            <h3>Elementy zestawu</h3>
            {!data.items.length ? (
              <>
                <p className="muted">
                  Nie rozpisano elementów. Możesz wczytać baterie, ładowarkę i opakowanie z
                  zachowanego opisu albo dodać je ręcznie.
                </p>
                {canManage && (
                  <button className="secondary-button" disabled={busy} onClick={initialize}>
                    Wczytaj elementy z opisu zestawu
                  </button>
                )}
              </>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Element</th>
                      <th>Sprawne / oczekiwane</th>
                      <th>Stan</th>
                      <th>Operacja</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((i) => (
                      <tr
                        key={i.id}
                        className={
                          !i.consumable && i.goodQuantity < i.expectedQuantity
                            ? 'kit-warning-row'
                            : ''
                        }
                      >
                        <td>
                          {displayText(i.name)}
                          <small>
                            {i.consumable ? 'Zużywalne' : 'Zwrotne'}
                            {i.serialNumber ? ' · SN ' + i.serialNumber : ''}
                          </small>
                        </td>
                        <td>
                          {i.goodQuantity} / {i.expectedQuantity}
                        </td>
                        <td>
                          {i.goodQuantity < i.expectedQuantity ? (
                            <span className="kit-attention">
                              ● {i.consumable ? 'Zużyte / brak' : 'Brak lub uszkodzenie'}
                            </span>
                          ) : (
                            'Kompletne'
                          )}
                        </td>
                        <td>
                          {canManage && (
                            <button
                              className="secondary-button"
                              disabled={busy}
                              onClick={() => {
                                setSelected(i);
                                setAdding(false);
                                setAction('INSPECT');
                                setQuantity(String(i.goodQuantity));
                                setSerial(i.serialNumber || '');
                                setNote('');
                              }}
                            >
                              Zmień stan elementu
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canManage && (
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setAdding(true);
                  setSelected(null);
                  setName('');
                  setExpected('1');
                  setQuantity('1');
                  setSerial('');
                  setNote('');
                  setConsumable(false);
                }}
              >
                + Dodaj element zestawu
              </button>
            )}
            {(adding || selected) && (
              <form className="position-form" onSubmit={save}>
                <h3>{displayText(adding ? 'Nowy element' : selected?.name)}</h3>
                <fieldset disabled={busy} className="form-grid">
                  {adding ? (
                    <>
                      <label>
                        Nazwa elementu
                        <input
                          required
                          maxLength={160}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </label>
                      <label>
                        Ilość w pełnym zestawie
                        <input
                          required
                          type="number"
                          min="1"
                          max="1000"
                          value={expected}
                          onChange={(e) => setExpected(e.target.value)}
                        />
                      </label>
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={consumable}
                          onChange={(e) => setConsumable(e.target.checked)}
                        />
                        Element zużywalny - brak nie blokuje wydania
                      </label>
                    </>
                  ) : (
                    <label>
                      Rodzaj operacji
                      <select
                        value={action}
                        onChange={(e) => {
                          setAction(e.target.value);
                          if (e.target.value === 'REPLACE') {
                            setSerial('');
                          }
                        }}
                      >
                        <option value="INSPECT">Kontrola - oznacz brak lub uszkodzenie</option>
                        <option value="RETURN">Zwrot brakującego elementu</option>
                        <option value="REPLACE">Uzupełnienie nowym elementem</option>
                      </select>
                    </label>
                  )}
                  <label>
                    Ile sprawnych elementów jest teraz w zestawie
                    <input
                      required
                      type="number"
                      min="0"
                      max={adding ? Number(expected) : selected?.expectedQuantity}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                    />
                  </label>
                  {(adding || action === 'REPLACE') && (
                    <label>
                      SN nowego elementu (opcjonalnie)
                      <input
                        maxLength={160}
                        value={serial}
                        onChange={(e) => setSerial(e.target.value)}
                      />
                    </label>
                  )}
                  <label>
                    Opis zmiany / co uszkodzono lub wymieniono
                    <textarea
                      required
                      maxLength={1000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                </fieldset>
                <div className="actions">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setSelected(null);
                      setAdding(false);
                    }}
                  >
                    Anuluj zmianę elementu
                  </button>
                  <button className="primary-button" disabled={busy}>
                    Zapisz stan zestawu
                  </button>
                </div>
              </form>
            )}
            <h3>Zestawy przekazane pracownikom</h3>
            {data.issueHistory.map((h) => (
              <details className="inventory-config" key={h.id}>
                <summary>
                  {h.recipient} · {date(h.createdAt)}
                </summary>
                <p className="muted">
                  Wydał: {h.actor} · {displayText(h.comment)}
                </p>
                <KitSnapshot value={h.kitJson} />
              </details>
            ))}
            <h3>Porównania przy zwrocie</h3>
            {data.comparisons.map((c, i) => (
              <div className="inventory-config" key={i}>
                <KitComparison value={c.comparisonJson} />
                <small>
                  {c.actor} · {date(c.createdAt)} · {displayText(c.comment)}
                </small>
              </div>
            ))}
            <h3>Historia urządzenia</h3>
            {[
              ...data.events,
              ...data.movements.map((e) => ({
                ...e,
                action: e.action === 'RETURN' ? 'DEVICE_RETURN' : e.action,
              })),
            ]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map((e, i) => (
                <div className="inventory-config" key={i}>
                  <strong>{actions[e.action] || e.action}</strong>
                  <p>{e.note}</p>
                  {e.afterJson && (
                    <p className="muted">
                      {state(e.beforeJson)} → {state(e.afterJson)}
                    </p>
                  )}
                  <small>
                    {e.actor} · {date(e.createdAt)}
                  </small>
                </div>
              ))}
          </>
        )}
      </section>
    </dialog>
  );
}

/**
 * Pokazuję zapisany opis i stan wyposażenia zestawu.
 * Dane wejściowe: pola value.
 * @returns elementy React składające się na opisany widok
 */
function KitSnapshot({ value }: { value: string }) {
  try {
    const rows = JSON.parse(value || '[]') as { name: string; quantity: number }[];
    return rows.length ? (
      <ul>
        {rows.map((r, i) => (
          <li key={i}>
            {displayText(r.name)}: {r.quantity}
            {r.quantity === 0 ? ' - nie wydano' : ''}
          </li>
        ))}
      </ul>
    ) : (
      <p className="muted">Starsze wydanie bez zapisanej listy.</p>
    );
  } catch {
    return null;
  }
}
/**
 * Porównuję wyposażenie wydane i zwrócone oraz wyróżniam pozostałe braki.
 * Dane wejściowe: pola value.
 * @returns elementy React składające się na opisany widok
 */
function KitComparison({ value }: { value: string }) {
  try {
    const rows = JSON.parse(value) as {
      name: string;
      issued: number;
      returned: number;
      consumable: boolean;
    }[];
    return (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Element</th>
              <th>Wydano</th>
              <th>Zwrócono sprawne</th>
              <th>Brak / uszkodzenie</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  {displayText(r.name)}
                  {r.consumable ? ' · zużywalne' : ''}
                </td>
                <td>{r.issued}</td>
                <td>{r.returned}</td>
                <td>
                  {r.issued - r.returned}
                  {r.consumable ? ' (nie blokuje)' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  } catch {
    return null;
  }
}
