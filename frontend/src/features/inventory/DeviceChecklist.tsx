import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
export interface KitEntry {
  id?: number;
  name: string;
  quantity: number;
}
export interface KitCheck {
  itemId?: number;
  name: string;
  goodQuantity: number;
}
type Marks = Record<string, boolean[]>;
/**
 * Buduję klucz zaznaczenia elementu, używając jego identyfikatora, a przy jego braku nazwy.
 * @param item przetwarzany element
 * @returns tekst z prefiksem id: albo name:
 */
const key = (item: KitEntry) => (item.id ? 'id:' + item.id : 'name:' + item.name);
/**
 * Przygotowuję pusty stan formularza.
 * @param items elementy do przetworzenia
 * @returns wynik operacji w postaci Marks
 */
function empty(items: KitEntry[]): Marks {
  return Object.fromEntries(
    items.map((i) => [key(i), Array.from({ length: i.quantity }, () => false)]),
  );
}
/**
 * Przygotowuję dane listy kontrolnej wyposażenia do zapisu.
 * @param items elementy do przetworzenia
 * @param marks stan zaznaczeń listy kontrolnej
 * @returns wynik operacji w postaci KitCheck[]
 */
function checks(items: KitEntry[], marks: Marks): KitCheck[] {
  return items.map((i) => ({
    name: i.name,
    ...(i.id ? { itemId: i.id } : {}),
    goodQuantity: (marks[key(i)] || []).filter(Boolean).length,
  }));
}
/**
 * Buduję widok listy kontrolnej wyposażenia narzędzia i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola items, marks, onChange, issuing, compareIssue.
 * @returns elementy React składające się na opisany widok
 */
export function DeviceChecklist({
  items,
  marks,
  onChange,
  issuing = false,
  compareIssue = false,
}: {
  items: KitEntry[];
  marks: Marks;
  onChange: (m: Marks) => void;
  issuing?: boolean;
  compareIssue?: boolean;
}) {
  return (
    <div className="device-checklist">
      <p className="muted">
        {issuing
          ? 'Zaznacz elementy faktycznie przekazywane pracownikowi. Odznaczone nie zostaną zapisane jako wydane.'
          : compareIssue
            ? 'Zaznacz elementy zwrócone. Porównujemy je z zapisanym wydaniem, a nie z pełną kartą produktu.'
            : 'Zaznacz tylko elementy obecne i sprawne. Odznaczone oznaczają brak lub uszkodzenie.'}{' '}
        Wszystkie pola zaczynają od „Nie”.
      </p>
      {items.map((item) => (
        <div className="device-check-group" key={key(item)}>
          <strong>
            {displayText(item.name)}
            <small>
              {compareIssue
                ? 'Wydano: ' + item.quantity + ' · Zwracasz: '
                : issuing
                  ? 'Przekazujesz: '
                  : ''}
              {(marks[key(item)] || []).filter(Boolean).length}
              {!compareIssue ? ' / ' + item.quantity : ''}
            </small>
          </strong>
          <div>
            {item.quantity === 0 ? (
              <span className="muted">Nie wydano - zwrot niewymagany</span>
            ) : item.quantity <= 20 ? (
              Array.from({ length: item.quantity }, (_, index) => (
                <label className="device-check-choice" key={index}>
                  <input
                    type="checkbox"
                    aria-label={displayText(
                      item.name +
                        (item.quantity > 1 ? ` · sztuka ${index + 1}` : '') +
                        (issuing ? ' - przekazano' : ' - obecne i sprawne'),
                    )}
                    checked={marks[key(item)]?.[index] ?? false}
                    onChange={(e) => {
                      const values = [...(marks[key(item)] || Array(item.quantity).fill(false))];
                      values[index] = e.target.checked;
                      onChange({ ...marks, [key(item)]: values });
                    }}
                  />
                  {item.quantity === 1
                    ? issuing
                      ? 'Przekazano'
                      : 'Obecne i sprawne'
                    : `Sztuka ${index + 1}`}
                </label>
              ))
            ) : (
              <label>
                Ilość obecna i sprawna
                <input
                  type="number"
                  min="0"
                  max={item.quantity}
                  value={(marks[key(item)] || []).filter(Boolean).length}
                  onChange={(e) =>
                    onChange({
                      ...marks,
                      [key(item)]: Array.from(
                        { length: item.quantity },
                        (_, i) => i < Number(e.target.value),
                      ),
                    })
                  }
                />
              </label>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
/**
 * Buduję formularz kontroli wyposażenia nowo przyjmowanego narzędzia.
 * Dane wejściowe: pola productId, locationId, orderLineId, autoAllocate, onChange.
 * @returns elementy React składające się na opisany widok
 */
export function NewDeviceInspection({
  productId,
  locationId,
  orderLineId,
  autoAllocate,
  onChange,
}: {
  productId: number;
  locationId: string;
  orderLineId: number | null;
  autoAllocate: boolean;
  onChange: (checks: KitCheck[] | null) => void;
}) {
  const [items, setItems] = useState<KitEntry[]>([]),
    [marks, setMarks] = useState<Marks>({}),
    [error, setError] = useState(''),
    [open, setOpen] = useState(true),
    [retry, setRetry] = useState(0);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    let active = true;
    setError('');
    change.current(null);
    const query = new URLSearchParams({
      productId: String(productId),
      locationId,
      autoAllocate: String(autoAllocate),
      ...(orderLineId ? { orderLineId: String(orderLineId) } : {}),
    });
    api<KitEntry[]>('/inventory/kit-template?' + query)
      .then((items) => {
        if (!active) {
          return;
        }
        setItems(items);
        const initial = empty(items);
        setMarks(initial);
        change.current(checks(items, initial));
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [productId, locationId, orderLineId, autoAllocate, retry]);
  const count = checks(items, marks).reduce((sum, c) => sum + c.goodQuantity, 0),
    total = items.reduce((sum, c) => sum + c.quantity, 0);
  return (
    <details
      className="device-inspection"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        Kontrola zestawu · zaznaczono {count}/{total}
        {count < total ? ' · wymaga uwagi' : ''}
      </summary>
      {error ? (
        <>
          <p role="alert" className="form-error">
            {displayText(error)}
          </p>
          <button type="button" className="secondary-button" onClick={() => setRetry((r) => r + 1)}>
            Wczytaj listę ponownie
          </button>
        </>
      ) : items.length === 0 ? (
        <p>Ładowanie elementów zestawu…</p>
      ) : (
        <>
          <DeviceChecklist
            items={items}
            marks={marks}
            onChange={(next) => {
              setMarks(next);
              change.current(checks(items, next));
            }}
          />
          <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
            Gotowe - zwiń kontrolę
          </button>
        </>
      )}
    </details>
  );
}
interface KitDetail {
  returnItems?: { id: number; name: string; expectedQuantity: number }[];
  asset: { version: string };
  items: { id: number; name: string; expectedQuantity: number }[];
}
/**
 * Udostępniam formularz szybkiego zwrotu narzędzia z listą kontrolną i uwagami.
 * Dane wejściowe: pola assetId, tag, onClose, onSaved, onBusyChange.
 * @returns elementy React składające się na opisany widok
 */
export function QuickToolReturn({
  assetId,
  tag,
  onClose,
  onSaved,
  onBusyChange,
}: {
  assetId: number;
  tag: string;
  onClose: () => void;
  onSaved: () => void;
  onBusyChange: (v: boolean) => void;
}) {
  const [data, setData] = useState<KitDetail | null>(null),
    [items, setItems] = useState<KitEntry[]>([]),
    [marks, setMarks] = useState<Marks>({}),
    [comment, setComment] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const nonce = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    mutate<KitDetail>('/inventory/assets/' + assetId + '/kit/initialize', {})
      .then((d) => {
        if (!active) {
          return;
        }
        setData(d);
        const rows = (d.returnItems?.length ? d.returnItems : d.items).map((i) => ({
          id: i.id,
          name: i.name,
          quantity: i.expectedQuantity,
        }));
        setItems(rows);
        setMarks(empty(rows));
        nonce.current = null;
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [assetId, retry]);
  useEffect(() => {
    nonce.current = null;
  }, [marks, comment]);
  /**
   * Zapisuję zmiany listy kontrolnej wyposażenia narzędzia.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!data) {
      return;
    }
    setBusy(true);
    onBusyChange(true);
    setError('');
    nonce.current ??= crypto.randomUUID();
    try {
      await mutate('/inventory/assets/' + assetId + '/kit/check-in', {
        requestId: nonce.current,
        expectedVersion: data.asset.version,
        checks: checks(items, marks),
        comment: comment || null,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się przyjąć zwrotu.');
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  return (
    <form className="quick-tool-return" onSubmit={save}>
      <h3>Przyjęcie zwrotu · {tag}</h3>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      <fieldset disabled={busy}>
        {!data ? (
          <>
            <p>Wczytywanie listy kontrolnej…</p>
            {error && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => setRetry((r) => r + 1)}
              >
                Wczytaj formularz ponownie
              </button>
            )}
          </>
        ) : (
          <DeviceChecklist
            items={items}
            marks={marks}
            onChange={setMarks}
            compareIssue={!!data.returnItems?.length}
          />
        )}
        {data && !data.returnItems?.length && (
          <p className="warning-banner">
            Starsze wydanie nie ma zapisanej listy wyposażenia. Kontrola opiera się na aktualnym
            zestawie urządzenia.
          </p>
        )}
        <label className="device-comment">
          Komentarz do zwrotu
          <textarea
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Np. uszkodzone opakowanie - wymaga wymiany; brak jednej baterii"
          />
        </label>
        <p className="muted">
          Potwierdzenie zapisze fizyczny zwrot. Braki lub uszkodzenia pozostawią żółte ostrzeżenie i
          blokadę kolejnego wydania.
        </p>
        <div className="actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>
            Anuluj zwrot urządzenia
          </button>
          <button className="primary-button" disabled={!data || busy}>
            Potwierdź fizyczny zwrot
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export interface IssueKitSelection {
  version: string;
  checks: KitCheck[];
  comment: string;
}
/**
 * Pokazuję listę kontrolną wyposażenia przekazywanego przy wydaniu narzędzia.
 * Dane wejściowe: pola assetId, onChange.
 * @returns elementy React składające się na opisany widok
 */
export function IssueKitChecklist({
  assetId,
  onChange,
}: {
  assetId: number;
  onChange: (value: IssueKitSelection | null) => void;
}) {
  const [data, setData] = useState<KitDetail | null>(null),
    [items, setItems] = useState<KitEntry[]>([]),
    [marks, setMarks] = useState<Marks>({}),
    [comment, setComment] = useState(''),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    let active = true;
    change.current(null);
    setData(null);
    setError('');
    mutate<KitDetail>('/inventory/assets/' + assetId + '/kit/prepare-issue', {})
      .then((d) => {
        if (!active) {
          return;
        }
        setData(d);
        const rows = d.items.map((i) => ({ id: i.id, name: i.name, quantity: i.expectedQuantity }));
        setItems(rows);
        setMarks(empty(rows));
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [assetId, retry]);
  useEffect(() => {
    if (data) {
      change.current({ version: data.asset.version, checks: checks(items, marks), comment });
    }
  }, [data, items, marks, comment]);
  return (
    <details className="device-inspection" open>
      <summary>Zestaw przekazywany pracownikowi</summary>
      {error && (
        <>
          <p className="form-error" role="alert">
            {displayText(error)}
          </p>
          <button className="secondary-button" type="button" onClick={() => setRetry((r) => r + 1)}>
            Wczytaj zestaw ponownie
          </button>
        </>
      )}
      {!data ? (
        <p>Ładowanie elementów do wydania…</p>
      ) : (
        <DeviceChecklist items={items} marks={marks} onChange={setMarks} issuing />
      )}
      <label className="device-comment">
        Komentarz do wydawanego zestawu
        <textarea
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Np. przekazano jedną baterię; druga zostaje w magazynie"
        />
      </label>
    </details>
  );
}
