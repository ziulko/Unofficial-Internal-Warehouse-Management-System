import { matchesSearch } from '@/lib/search';
import { displayText } from '@/lib/displayText';
import { NewDeviceInspection, type KitCheck } from './DeviceChecklist';
import { SiteReturns } from './SiteReturns';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Product {
  id: number;
  sku: string;
  name: string;
  tracking: string;
  unit: string;
  baseUnitId: number;
}
interface Delivery {
  orderId: number;
  number: string;
  version: string;
  lineId: number;
  productId: number;
  description: string;
  remaining: number;
  unit: string;
  tracking: string;
  sku: string;
}
interface Asset {
  tag: string;
  serialNumber: string;
  accessoryNotes: string;
  kitChecks: KitCheck[] | null;
}
interface Line {
  key: string;
  productId: number;
  name: string;
  sku: string;
  tracking: string;
  unit: string;
  decimals: number;
  orderLineId: number | null;
  orderNumber: string | null;
  expectedOrderVersion: string | null;
  remaining: number | null;
  quantity: string;
  assets: Asset[];
}
interface Document {
  id: number;
  number: string;
  reference: string;
  createdAt: string;
  actor: string;
  lines: number;
}
interface Detail {
  lines: {
    receiptId: number;
    sku: string;
    name: string;
    unit: string;
    quantity: number;
    baseQuantity: number;
    baseUnit: string;
    orderNumber: string | null;
    remaining: number | null;
  }[];
  tools: { tag: string; serialNumber: string | null; name: string; sku: string }[];
}
/**
 * Buduję widok dokumentów przyjęć i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola locationId, creating, initialProduct, units, onCreatingChange, onBusyChange, onSaved, revision.
 * @returns elementy React składające się na opisany widok
 */
export function ReceiptDocuments({
  locationId,
  creating,
  initialProduct,
  units,
  onCreatingChange,
  onBusyChange,
  onSaved,
  revision,
}: {
  locationId: string;
  creating: boolean;
  initialProduct: Product | null;
  units: { id: number; name: string; decimalPlaces: number }[];
  onCreatingChange: (v: boolean) => void;
  onBusyChange: (v: boolean) => void;
  onSaved: () => void;
  revision: number;
}) {
  const [lines, setLines] = useState<Line[]>([]),
    [deliveries, setDeliveries] = useState<Delivery[]>([]),
    [lookup, setLookup] = useState<Product[]>([]),
    [deliverySearch, setDeliverySearch] = useState(''),
    [productSearch, setProductSearch] = useState(''),
    [deliveryId, setDeliveryId] = useState(''),
    [productId, setProductId] = useState(''),
    [reference, setReference] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [documents, setDocuments] = useState<Document[]>([]),
    [selected, setSelected] = useState<number | null>(null),
    [detail, setDetail] = useState<Detail | null>(null);
  const [siteReturn, setSiteReturn] = useState(false);
  const [autoAllocate, setAutoAllocate] = useState(true);
  const nonce = useRef<string | null>(null),
    seeded = useRef(false);
  /**
   * Wybieram lub przygotowuję pozycję zamówienia dla przyjęcia.
   * @param d dokument lub data
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  function orderLine(d: Delivery): Line {
    return {
      key: crypto.randomUUID(),
      productId: d.productId,
      name: d.description,
      sku: d.sku,
      tracking: d.tracking,
      unit: d.unit,
      decimals: units.find((u) => u.name === d.unit)?.decimalPlaces ?? 6,
      orderLineId: d.lineId,
      orderNumber: d.number,
      expectedOrderVersion: d.version,
      remaining: d.remaining,
      quantity: '1',
      assets:
        d.tracking === 'SERIAL'
          ? [{ tag: '', serialNumber: '', accessoryNotes: '', kitChecks: null }]
          : [],
    };
  }
  /**
   * Przygotowuję pozycję przyjęcia niezależną od zamówienia.
   * @param p dane operacji opisane przez typ Product
   * @returns obiekt ze stanem i danymi przygotowanymi przez funkcję
   */
  function manualLine(p: Product): Line {
    return {
      key: crypto.randomUUID(),
      productId: p.id,
      name: p.name,
      sku: p.sku,
      tracking: p.tracking,
      unit: p.unit,
      decimals: units.find((u) => u.id === p.baseUnitId)?.decimalPlaces ?? 6,
      orderLineId: null,
      orderNumber: null,
      expectedOrderVersion: null,
      remaining: null,
      quantity: '1',
      assets:
        p.tracking === 'SERIAL'
          ? [{ tag: '', serialNumber: '', accessoryNotes: '', kitChecks: null }]
          : [],
    };
  }
  useEffect(() => {
    let active = true;
    api<Document[]>('/inventory/receipt-documents?locationId=' + locationId)
      .then((r) => {
        if (active) {
          setDocuments(r);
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
  }, [locationId, revision]);
  useEffect(() => {
    if (creating) {
      setSiteReturn(false);
      seeded.current = false;
      setLines([]);
      setReference('');
      setDeliverySearch('');
      setProductSearch('');
      setDeliveryId('');
      setProductId('');
      setSelected(null);
      setDetail(null);
      setError('');
      setNotice('');
      nonce.current = null;
    }
  }, [creating]);
  useEffect(() => {
    if (!creating) {
      return;
    }
    let active = true;
    setLoading(true);
    api<Delivery[]>('/inventory/receivable-orders?locationId=' + locationId)
      .then((r) => {
        if (!active) {
          return;
        }
        setDeliveries(r);
        if (!seeded.current) {
          seeded.current = true;
          if (initialProduct && autoAllocate) {
            setLines([manualLine(initialProduct)]);
          } else if (initialProduct) {
            const candidates = r.filter((d) => d.productId === initialProduct.id);
            if (candidates.length === 1) {
              setLines([orderLine(candidates[0])]);
            } else if (candidates.length > 1) {
              setDeliverySearch(initialProduct.sku);
              setNotice(
                'Produkt ma kilka pozycji zamówień. Wybierz właściwą pozycję dostawy poniżej.',
              );
            } else {
              setLines([manualLine(initialProduct)]);
            }
          }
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
  }, [creating, locationId, autoAllocate]);
  useEffect(() => {
    if (!creating) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(
      () =>
        api<Product[]>('/inventory/lookup?q=' + encodeURIComponent(productSearch))
          .then((r) => {
            if (active) {
              setLookup(r);
            }
          })
          .catch((e) => {
            if (active) {
              setError(e.message);
            }
          }),
      200,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [creating, productSearch]);
  useEffect(() => {
    nonce.current = null;
  }, [lines, reference, locationId, autoAllocate]);
  useEffect(() => {
    let active = true;
    setDetail(null);
    if (selected !== null) {
      api<Detail>('/inventory/receipt-documents/' + selected)
        .then((r) => {
          if (active) {
            setDetail(r);
          }
        })
        .catch((e) => {
          if (active) {
            setError(e.message);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [selected]);
  /**
   * Aktualizuję ilość w pozycji formularza.
   * @param key klucz lub identyfikator wskazanego elementu
   * @param value wartość wejściowa do sprawdzenia lub przekształcenia
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function changeQuantity(key: string, value: string) {
    setLines((old) =>
      old.map((l) => {
        if (l.key !== key) {
          return l;
        }
        const count = Number(value);
        return {
          ...l,
          quantity: value,
          assets:
            l.tracking === 'SERIAL' && Number.isInteger(count) && count > 0 && count <= 100
              ? Array.from(
                  { length: count },
                  (_, i) =>
                    l.assets[i] || {
                      tag: '',
                      serialNumber: '',
                      accessoryNotes: '',
                      kitChecks: null,
                    },
                )
              : [],
        };
      }),
    );
  }
  /**
   * Aktualizuję wybór egzemplarza narzędzia i jego wyposażenia.
   * @param key klucz lub identyfikator wskazanego elementu
   * @param index indeks elementu w kolekcji
   * @param field nazwa sprawdzanego pola
   * @param value wartość wejściowa do sprawdzenia lub przekształcenia
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function changeAsset(key: string, index: number, field: keyof Asset, value: string) {
    setLines((old) =>
      old.map((l) =>
        l.key === key
          ? { ...l, assets: l.assets.map((a, i) => (i === index ? { ...a, [field]: value } : a)) }
          : l,
      ),
    );
  }
  /**
   * Obsługuję zatwierdzenie formularza dokumentów przyjęć.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!lines.length) {
      return;
    }
    if (lines.some((l) => l.assets.some((a) => a.kitChecks === null))) {
      setError('Wczytaj listę kontrolną każdego urządzenia przed zapisem.');
      return;
    }
    setBusy(true);
    onBusyChange(true);
    setError('');
    nonce.current ??= crypto.randomUUID();
    try {
      const result = await mutate<{ id: number; number: string }>('/inventory/receipt-documents', {
        requestId: nonce.current,
        locationId: Number(locationId),
        reference,
        autoAllocate,
        lines: lines.map((l) => ({
          productId: l.productId,
          orderLineId: l.orderLineId,
          expectedOrderVersion: l.expectedOrderVersion,
          quantity: l.quantity,
          assets: l.assets.map((a) => ({
            ...a,
            serialNumber: a.serialNumber || null,
            accessoryNotes: a.accessoryNotes || null,
          })),
        })),
      });
      onCreatingChange(false);
      setSelected(result.id);
      setNotice(
        'Zapisano ' +
          result.number +
          '. Przyjęto wszystkie pozycje i zaktualizowano stany oraz powiązane zamówienia.',
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się przyjąć dostawy.');
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  const candidates = deliveries.filter(
      (d) =>
        !lines.some((l) => l.orderLineId === d.lineId) &&
        matchesSearch(deliverySearch, d.number + ' ' + d.sku + ' ' + d.description),
    ),
    manualCandidates = lookup.filter(
      (p) => !lines.some((l) => l.orderLineId === null && l.productId === p.id),
    ),
    toolCount = lines.reduce((count, l) => count + l.assets.length, 0),
    document = documents.find((d) => d.id === selected);
  /**
   * Renderuję pozycję przyjęcia z ilością, źródłem zamówienia i formularzem kontroli nowych egzemplarzy narzędzi.
   * @param l lokalizacja albo element listy
   * @param i indeks elementu
   * @returns element JSX wiersza z akcją usunięcia i polami edycji przyjęcia
   */
  const renderLine = (l: Line, i: number) => (
    <div className="receipt-document-line" key={l.key}>
      <div className="section-heading">
        <div>
          <h4>
            {i + 1}. {displayText(l.name)}
          </h4>
          <p className="muted">
            {l.sku} ·{' '}
            {l.orderNumber
              ? 'Zamówienie: ' + l.orderNumber
              : autoAllocate
                ? 'Automatyczne rozliczenie zamówień'
                : 'Przyjęcie niezależne'}
            {l.remaining !== null ? ' · pozostało ' + l.remaining + ' ' + l.unit : ''}
          </p>
        </div>
        <button
          className="secondary-button"
          type="button"
          onClick={() => setLines((old) => old.filter((x) => x.key !== l.key))}
        >
          Usuń pozycję {i + 1}
        </button>
      </div>
      {!autoAllocate &&
        l.orderLineId === null &&
        deliveries.some((d) => d.productId === l.productId) && (
          <p className="warning-banner">
            Ten produkt ma zamówienie do odbioru. Ta niezależna pozycja go nie rozliczy - wybierz
            pozycję zamówienia powyżej, jeśli to jego dostawa.
          </p>
        )}
      <label className="receipt-quantity-label">
        Ilość pozycji {i + 1} · {l.unit}
        <input
          required
          type="number"
          min={l.tracking === 'SERIAL' ? 1 : 10 ** -l.decimals}
          step={l.tracking === 'SERIAL' ? 1 : 10 ** -l.decimals}
          max={l.remaining ?? (l.tracking === 'SERIAL' ? 100 : undefined)}
          value={l.quantity}
          onChange={(e) => changeQuantity(l.key, e.target.value)}
        />
      </label>
      {l.tracking === 'SERIAL' && (
        <>
          <p className="muted">
            Każdy egzemplarz musi mieć unikalny numer ewidencyjny. Wyposażenie zostanie zapisane z
            zamówienia lub karty produktu.
          </p>
          {l.assets.map((a, j) => (
            <div className="inventory-asset-input" key={j}>
              <h4>Egzemplarz {j + 1}</h4>
              <div className="form-grid">
                <label>
                  Numer ewidencyjny · pozycja {i + 1}, egzemplarz {j + 1} *
                  <input
                    required
                    pattern="[A-Za-z0-9._/-]{1,80}"
                    value={a.tag}
                    onChange={(e) => changeAsset(l.key, j, 'tag', e.target.value)}
                  />
                </label>
                <label>
                  Numer seryjny · pozycja {i + 1}, egzemplarz {j + 1}
                  <input
                    maxLength={160}
                    value={a.serialNumber}
                    onChange={(e) => changeAsset(l.key, j, 'serialNumber', e.target.value)}
                  />
                </label>
                <label className="device-comment">
                  Komentarz do kontroli · pozycja {i + 1}, egzemplarz {j + 1}
                  <textarea
                    maxLength={1000}
                    value={a.accessoryNotes}
                    onChange={(e) => changeAsset(l.key, j, 'accessoryNotes', e.target.value)}
                    placeholder="Np. uszkodzone opakowanie - wymaga wymiany; brak baterii"
                  />
                </label>
              </div>
              <NewDeviceInspection
                productId={l.productId}
                locationId={locationId}
                orderLineId={l.orderLineId}
                autoAllocate={autoAllocate}
                onChange={(checks) =>
                  setLines((old) =>
                    old.map((row) =>
                      row.key === l.key
                        ? {
                            ...row,
                            assets: row.assets.map((item, index) =>
                              index === j ? { ...item, kitChecks: checks } : item,
                            ),
                          }
                        : row,
                    ),
                  )
                }
              />
            </div>
          ))}
        </>
      )}
    </div>
  );
  return (
    <>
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
      {creating && (
        <section className="panel receipt-mode">
          <h2>Rodzaj przyjęcia</h2>
          <div className="actions">
            <button
              type="button"
              className={siteReturn ? 'secondary-button' : 'primary-button'}
              disabled={busy}
              onClick={() => setSiteReturn(false)}
            >
              Dostawa od dostawcy
            </button>
            <button
              type="button"
              className={siteReturn ? 'primary-button' : 'secondary-button'}
              disabled={busy}
              onClick={() => setSiteReturn(true)}
            >
              Zwrot z budowy / nadwyżka
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => onCreatingChange(false)}
            >
              Zakończ przyjmowanie
            </button>
          </div>
          <p className="muted">
            Dostawa może uzupełniać zamówienia. Zwrot rozlicza wcześniejsze wydanie - nigdy
            zamówienie dostawcy.
          </p>
        </section>
      )}
      {creating && siteReturn && (
        <SiteReturns
          locationId={locationId}
          onSaved={onSaved}
          onBusyChange={(v) => {
            setBusy(v);
            onBusyChange(v);
          }}
        />
      )}
      {creating && !siteReturn && (
        <section className="panel">
          <h2>Nowe przyjęcie towaru</h2>
          <p className="muted">
            Dodaj wszystkie pozycje dostawy do jednego dokumentu. Stan zwiększy się dopiero po
            potwierdzeniu całości; błąd jednej pozycji wycofa całe przyjęcie.
          </p>
          <form onSubmit={submit}>
            <fieldset disabled={busy || loading}>
              <label className="inventory-search">
                Dokument / numer dostawy *
                <input
                  required
                  maxLength={80}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="WZ dostawcy / faktura / dostawa"
                />
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={autoAllocate}
                  onChange={(e) => {
                    setAutoAllocate(e.target.checked);
                    setLines([]);
                    seeded.current = false;
                  }}
                />
                Automatycznie rozlicz najstarsze zamówienia
              </label>
              <p className="muted">
                W trybie automatycznym podaj całą dostawę w jednostkach podstawowych. Serwer
                uzupełni kolejno najstarsze zatwierdzone zamówienia tego magazynu; nadwyżka
                pozostanie przyjęciem poza zamówieniem. Zwroty z budowy przyjmuj w osobnym trybie
                powyżej - nie rozliczają zamówień.
              </p>
              {!autoAllocate && (
                <>
                  <h3>Dodaj pozycję z zatwierdzonego zamówienia</h3>
                  <div className="form-grid">
                    <label>
                      Szukaj dostawy
                      <input
                        type="search"
                        value={deliverySearch}
                        onChange={(e) => {
                          setDeliverySearch(e.target.value);
                          setDeliveryId('');
                        }}
                        placeholder="Numer zamówienia, SKU lub nazwa"
                      />
                    </label>
                    <label>
                      Pozycja zamówienia
                      <select value={deliveryId} onChange={(e) => setDeliveryId(e.target.value)}>
                        <option value="">Wybierz pozycję do przyjęcia</option>
                        {candidates.slice(0, 50).map((d) => (
                          <option key={d.lineId} value={d.lineId}>
                            {d.sku} · {displayText(d.description)} · pozostało {d.remaining}{' '}
                            {d.unit} · {d.number}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!deliveryId || lines.length >= 50}
                    onClick={() => {
                      const d = deliveries.find((d) => d.lineId === Number(deliveryId));
                      if (d) {
                        setLines((old) =>
                          old.some((l) => l.orderLineId === d.lineId)
                            ? old
                            : [...old, orderLine(d)],
                        );
                      }
                      setDeliveryId('');
                    }}
                  >
                    + Dodaj pozycję zamówienia
                  </button>
                  {!deliveries.length && (
                    <p className="muted">
                      Brak zatwierdzonych pozycji do przyjęcia w tym magazynie.
                    </p>
                  )}
                </>
              )}
              <details open={autoAllocate} className="inventory-config">
                <summary>
                  {autoAllocate ? 'Dodaj produkt dostawy' : 'Dodaj produkt bez zamówienia'}
                </summary>
                <p className="muted">
                  Ilość podaj w jednostce podstawowej produktu. Rozliczenie według kolejności
                  zamówień działa po zaznaczeniu opcji automatycznej.
                </p>
                <div className="form-grid">
                  <label>
                    Szukaj produktu
                    <input
                      type="search"
                      maxLength={100}
                      value={productSearch}
                      onChange={(e) => {
                        setProductSearch(e.target.value);
                        setProductId('');
                      }}
                      placeholder="Nazwa, rodzina lub SKU"
                    />
                  </label>
                  <label>
                    Produkt dostawy
                    <select value={productId} onChange={(e) => setProductId(e.target.value)}>
                      <option value="">Wybierz produkt</option>
                      {['BULK', 'SERIAL'].map((kind) => (
                        <optgroup key={kind} label={kind === 'BULK' ? 'Materiały' : 'Narzędzia'}>
                          {manualCandidates
                            .filter((p) => p.tracking === kind)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.sku} · {displayText(p.name)}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={!productId || lines.length >= 50}
                  onClick={() => {
                    const p = lookup.find((p) => p.id === Number(productId));
                    if (p) {
                      setLines((old) =>
                        old.some((l) => l.orderLineId === null && l.productId === p.id)
                          ? old
                          : [...old, manualLine(p)],
                      );
                    }
                    setProductId('');
                  }}
                >
                  + Dodaj produkt do dostawy
                </button>
                <p className="muted">
                  Wyszukiwarka pokazuje do 50 produktów. Doprecyzuj nazwę lub SKU, aby znaleźć
                  pozostałe.
                </p>
              </details>
              <h3>Pozycje dostawy · {lines.length}/50</h3>
              {lines.length === 0 ? (
                <p className="empty-state">Dodaj co najmniej jedną pozycję dostawy.</p>
              ) : (
                <>
                  {['BULK', 'SERIAL'].map((kind) => (
                    <section className="receipt-product-group" key={kind}>
                      <h3>{kind === 'BULK' ? 'Materiały w dostawie' : 'Narzędzia w dostawie'}</h3>
                      {lines.filter((l) => l.tracking === kind).length === 0 ? (
                        <p className="muted">Brak pozycji tego typu.</p>
                      ) : (
                        lines
                          .filter((l) => l.tracking === kind)
                          .map((l) => renderLine(l, lines.indexOf(l)))
                      )}
                    </section>
                  ))}
                </>
              )}
              <p className="batch-summary">
                Pozycje dostawy: {lines.length} · Egzemplarze narzędzi: {toolCount}
              </p>
              {toolCount > 100 && (
                <p className="form-error">
                  Jedno przyjęcie może zawierać najwyżej 100 egzemplarzy narzędzi.
                </p>
              )}
              <div className="actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => onCreatingChange(false)}
                >
                  Anuluj przyjęcie
                </button>
                <button
                  className="primary-button"
                  disabled={
                    busy ||
                    loading ||
                    !lines.length ||
                    toolCount > 100 ||
                    lines.some((l) => l.assets.some((a) => a.kitChecks === null))
                  }
                >
                  {busy ? 'Zapisywanie…' : 'Potwierdź całe przyjęcie'}
                </button>
              </div>
            </fieldset>
          </form>
        </section>
      )}
      {!creating && (
        <>
          <section className="panel">
            <h2>Dokumenty przyjęć</h2>
            <p className="muted">
              Do 100 najnowszych dokumentów z wybranej lokalizacji. Wcześniejsze pojedyncze
              przyjęcia pozostają w historii ruchów.
            </p>
            {documents.length === 0 ? (
              <p className="empty-state">
                Brak przyjęć zbiorowych. Użyj przycisku „Nowe przyjęcie”.
              </p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Numer / dostawa</th>
                      <th>Pozycje</th>
                      <th>Przyjmujący / data</th>
                      <th>Szczegóły</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <strong>{d.number}</strong>
                          <small>{d.reference}</small>
                        </td>
                        <td>{d.lines}</td>
                        <td>
                          {d.actor}
                          <small>
                            {new Date(
                              /(?:Z|[+-]\d{2}:\d{2})$/.test(d.createdAt)
                                ? d.createdAt
                                : d.createdAt + 'Z',
                            ).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                          </small>
                        </td>
                        <td>
                          <button
                            className="secondary-button"
                            onClick={() => {
                              setSelected(d.id);
                              setError('');
                            }}
                          >
                            Szczegóły przyjęcia
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {selected !== null && (
            <section className="panel">
              <div className="section-heading">
                <h2>{document?.number || 'PZ-' + selected}</h2>
                <button className="secondary-button" onClick={() => setSelected(null)}>
                  Zamknij szczegóły
                </button>
              </div>
              {!detail ? (
                <p>Ładowanie pozycji…</p>
              ) : (
                <>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Produkt</th>
                          <th>Przyjęto</th>
                          <th>Przyjęto w jednostce podstawowej</th>
                          <th>Zamówienie</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.lines.map((l) => (
                          <tr key={l.receiptId}>
                            <td>
                              {displayText(l.name)}
                              <small>{l.sku}</small>
                            </td>
                            <td>
                              {l.quantity} {l.unit}
                            </td>
                            <td>
                              {l.baseQuantity} {l.baseUnit}
                            </td>
                            <td>
                              {l.orderNumber || 'Poza zamówieniem'}
                              {l.remaining !== null && (
                                <small>
                                  Do uzupełnienia teraz: {l.remaining} {l.unit}
                                </small>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {detail.tools.length > 0 && (
                    <>
                      <h3>Przyjęte egzemplarze</h3>
                      <ul>
                        {detail.tools.map((t) => (
                          <li key={t.tag}>
                            {t.tag} · {displayText(t.name)} · SN: {t.serialNumber || 'nie podano'}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
