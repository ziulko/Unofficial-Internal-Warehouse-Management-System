import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Item {
  productId: number;
  name: string;
  sku: string;
  quantity: number;
  returned: number;
  unit: string;
  returnable: boolean;
  decimals: number;
}
interface Detail {
  canReceive: boolean;
  materials: Item[];
  returns: {
    productId: number;
    quantity: number;
    reference: string;
    createdAt: string;
    actor: string;
  }[];
}
/**
 * Buduję widok zwrotów materiałów i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola documentId, onSaved, onBusyChange.
 * @returns elementy React składające się na opisany widok
 */
export function MaterialReturns({
  documentId,
  onSaved,
  onBusyChange,
}: {
  documentId: number;
  onSaved: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [data, setData] = useState<Detail | null>(null),
    [item, setItem] = useState<Item | null>(null),
    [quantity, setQuantity] = useState('1'),
    [reference, setReference] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const nonce = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    setData(null);
    setItem(null);
    api<Detail>('/inventory/issue-documents/' + documentId)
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
  }, [documentId, revision]);
  useEffect(() => {
    nonce.current = null;
  }, [item, quantity, reference, documentId]);
  /**
   * Zapisuję zmiany zwrotów materiałów.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!item) {
      return;
    }
    setBusy(true);
    onBusyChange(true);
    setError('');
    nonce.current ??= crypto.randomUUID();
    try {
      await mutate('/inventory/issue-documents/' + documentId + '/returns', {
        requestId: nonce.current,
        productId: item.productId,
        quantity,
        reference,
      });
      setNotice('Przyjęto zwrot i zwiększono stan. Zamówienia dostawców pozostają bez zmian.');
      setRevision((v) => v + 1);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać zwrotu.');
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  return (
    <section className="inventory-config">
      <h3>Zwroty z tego wydania</h3>
      <p className="muted">
        Wyposażenie ilościowe do zwrotu, np. kliny, oraz niewykorzystane materiały zużywalne.
        Oddawaj tylko sprawne elementy nadające się do ponownego użycia. Egzemplarze narzędzi
        zwrócisz w zakładce „Narzędzia”.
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
      {data && (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Produkt / przeznaczenie</th>
                  <th>Wydano</th>
                  <th>Zwrócono</th>
                  <th>Pozostało poza magazynem</th>
                  <th>Operacja</th>
                </tr>
              </thead>
              <tbody>
                {data.materials.map((m) => (
                  <tr key={m.productId}>
                    <td>
                      {displayText(m.name)}
                      <small>
                        {m.sku} · {m.returnable ? 'Do zwrotu' : 'Zużywalne'}
                      </small>
                    </td>
                    <td>
                      {m.quantity} {m.unit}
                    </td>
                    <td>
                      {m.returned} {m.unit}
                    </td>
                    <td>
                      {Number((m.quantity - m.returned).toFixed(6))} {m.unit}
                    </td>
                    <td>
                      {data.canReceive && m.returned < m.quantity && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={busy}
                          onClick={() => {
                            setItem(m);
                            setQuantity(String(Number((m.quantity - m.returned).toFixed(6))));
                            setReference('');
                            setError('');
                          }}
                        >
                          Przyjmij zwrot ilościowy
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {item && (
            <form className="position-form" onSubmit={save}>
              <h4>Zwrot: {displayText(item.name)}</h4>
              <fieldset disabled={busy} className="form-grid">
                <label>
                  Ilość zwracana · {item.unit}
                  <input
                    required
                    type="number"
                    min={10 ** -item.decimals}
                    step={10 ** -item.decimals}
                    max={Number((item.quantity - item.returned).toFixed(6))}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                </label>
                <label>
                  Uwagi / dokument zwrotu
                  <input
                    required
                    maxLength={120}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </label>
                <label className="checkbox-label">
                  <input required type="checkbox" />
                  Potwierdzam przyjęcie elementów nadających się do ponownego użycia.
                </label>
              </fieldset>
              <div className="actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => setItem(null)}
                >
                  Anuluj zwrot
                </button>
                <button className="primary-button" disabled={busy}>
                  Potwierdź zwrot ilościowy
                </button>
              </div>
            </form>
          )}
          {data.returns.length > 0 && (
            <>
              <h4>Historia zwrotów</h4>
              <ul>
                {data.returns.map((r, i) => (
                  <li key={i}>
                    {displayText(data.materials.find((m) => m.productId === r.productId)?.name)}:{' '}
                    {r.quantity} · {r.actor} ·{' '}
                    {new Date(
                      /(?:Z|[+-]\d{2}:\d{2})$/.test(r.createdAt) ? r.createdAt : r.createdAt + 'Z',
                    ).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}{' '}
                    · {r.reference}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
