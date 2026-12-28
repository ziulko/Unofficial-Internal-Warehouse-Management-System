import { displayText } from '@/lib/displayText';
import {
  ConfigurationWarnings,
  type ConfigurationWarning,
} from '@/components/ui/ConfigurationWarnings';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Rule {
  id: number;
  categoryId: number;
  category: string;
  maxAmount: number | null;
}
interface Context {
  warnings: ConfigurationWarning[];
  departments: { id: number; name: string; rules: Rule[] }[];
  units: { id: number; name: string }[];
  products: {
    id: number;
    sku: string;
    name: string;
    baseUnitId: number;
    purchasingCategoryId: number;
  }[];
  warehouses: { id: number; name: string }[];
  productUnits: { productId: number; unitId: number; factor: number }[];
}
interface Order {
  warehouseId: number | null;
  warehouse: string | null;
  id: number;
  number: string;
  department: string;
  category: string | null;
  requestedBy: string;
  status: string;
  totalAmount: number | null;
  currency: string;
  createdAt: string;
  version: string;
  canDecide: boolean | number;
}
interface Detail {
  destinationWarehouse: { id: number; name: string }[];
  lines: {
    id: number;
    productId: number | null;
    productSnapshot: string | null;
    description: string;
    unit: string;
    quantity: number;
    received: number;
    unitPrice: number;
  }[];
  decisions: { decision: string; comment: string | null; decidedAt: string; decidedBy: string }[];
}
const statusNames: Record<string, string> = {
  SUBMITTED: 'Do zatwierdzenia',
  APPROVED: 'Zatwierdzone',
  REJECTED: 'Odrzucone',
  DRAFT: 'Szkic',
  ORDERED: 'Zamówione',
  RECEIVED: 'Odebrane',
  CANCELLED: 'Anulowane',
};
/**
 * Odczytuję migawkę wariantu z JSON i renderuję SKU, markę, przelicznik oraz atrybuty.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns fragment JSX opisu zamówionego wariantu albo komunikat o niepoprawnym opisie
 */
function snapshotView(value: string) {
  try {
    const p = JSON.parse(value) as {
      sku: string;
      brand?: string;
      purchaseUnit: string;
      baseUnit?: string;
      baseQuantityPerUnit: number;
      attributes?: { name: string; value: string }[];
    };
    return (
      <div>
        <p className="muted">
          SKU: {p.sku} · {p.brand || 'Marka niepodana'} · 1 {p.purchaseUnit} ={' '}
          {p.baseQuantityPerUnit} {p.baseUnit || 'jednostek podstawowych'}
        </p>
        <dl className="inventory-attributes">
          {p.attributes?.map((a, i) => (
            <div key={i}>
              <dt>{displayText(a.name)}</dt>
              <dd>{displayText(a.value)}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  } catch {
    return <p className="muted">Nie udało się odczytać opisu wariantu.</p>;
  }
}
/**
 * Buduję widok zamówień zakupowych i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function OrdersPage() {
  const [context, setContext] = useState<Context | null>(null),
    [orders, setOrders] = useState<Order[]>([]),
    [dept, setDept] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false),
    [creating, setCreating] = useState(false),
    [selected, setSelected] = useState<Order | null>(null),
    [detail, setDetail] = useState<Detail | null>(null);
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [purchaseCategory, setPurchaseCategory] = useState('');
  const [lines, setLines] = useState([{ key: 1, productId: '' }]);
  useEffect(() => {
    let active = true;
    Promise.all([api<Context>('/orders/context'), api<Order[]>('/orders')])
      .then(([c, o]) => {
        if (active) {
          setContext(c);
          setOrders(o);
          setDept(String(c.departments[0]?.id || ''));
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
    let active = true;
    api<Order[]>('/orders' + (warehouseFilter ? '?warehouseId=' + warehouseFilter : ''))
      .then((o) => {
        if (active) {
          setOrders(o);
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
  }, [warehouseFilter]);
  /**
   * Ponownie wczytuję dane zamówień zakupowych.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function reload() {
    setOrders(
      await api<Order[]>('/orders' + (warehouseFilter ? '?warehouseId=' + warehouseFilter : '')),
    );
    setContext(await api<Context>('/orders/context'));
  }
  /**
   * Otwieram szczegóły zamówień zakupowych.
   * @param order dane zamówienia
   * @returns Promise zakończenia operacji
   */
  async function open(order: Order) {
    setSelected(order);
    setDetail(null);
    setError('');
    try {
      setDetail(await api<Detail>('/orders/' + order.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się pobrać zamówienia.');
    }
  }
  /**
   * Obsługuję zatwierdzenie formularza zamówień zakupowych.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutate('/orders', {
        departmentId: Number(dept),
        categoryId: Number(f.get('category')),
        warehouseId: f.get('warehouse') ? Number(f.get('warehouse')) : null,
        lines: lines.map((line) => ({
          productId: line.productId ? Number(line.productId) : null,
          description: f.get('description-' + line.key),
          quantity: String(f.get('quantity-' + line.key)),
          unitId: Number(f.get('unit-' + line.key)),
          unitPrice: String(f.get('price-' + line.key)),
        })),
      });
      setCreating(false);
      setLines([{ key: 1, productId: '' }]);
      await reload();
      setNotice('Zamówienie wysłano do wskazanych osób zatwierdzających.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się złożyć zamówienia.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Zapisuję decyzję dotyczącą oczekującej operacji z kontrolą aktualnego stanu.
   * @param event zdarzenie aplikacji lub interfejsu
   * @returns Promise zakończenia operacji
   */
  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      return;
    }
    const f = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutate('/orders/' + selected.id + '/decision', {
        expectedVersion: selected.version,
        decision: f.get('decision'),
        comment: f.get('comment') || null,
      });
      setSelected(null);
      setDetail(null);
      await reload();
      setNotice('Zapisano decyzję i jej autora.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać decyzji.');
      await reload();
    } finally {
      setPending(false);
    }
  }
  const department = context?.departments.find((d) => d.id === Number(dept));
  return (
    <>
      <p className="eyebrow">ZAKUPY I ZATWIERDZANIE</p>
      <div className="section-heading">
        <h1>Zamówienia</h1>
        {!!context?.departments.some((d) => d.rules.length > 0) && !creating && (
          <button
            className="primary-button"
            onClick={() => {
              setCreating(true);
              setSelected(null);
              setPurchaseCategory('');
              setLines([{ key: 1, productId: '' }]);
            }}
          >
            + Nowe zamówienie
          </button>
        )}
      </div>
      <p className="muted">
        Własne zamówienia, podgląd działu zgodny z uprawnieniami oraz sprawy przypisane do
        zatwierdzenia. Pokazujemy do 200 najnowszych dostępnych zamówień.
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
      <ConfigurationWarnings warnings={context?.warnings} />
      {creating && context && (
        <section className="panel">
          <h2>Nowe zamówienie</h2>
          <p className="muted">
            Kwoty w PLN, według kategorii i limitu przyznanego działowi. Pozycja z katalogu będzie
            możliwa do przyjęcia w Magazynie po zatwierdzeniu. Opis ręczny nie zmienia stanu
            magazynowego. Złożenie przekazuje wniosek do decyzji; nie wysyła go do dostawcy.
          </p>
          <form onSubmit={submit}>
            <fieldset disabled={pending}>
              <div className="form-grid">
                <label>
                  Dział zamawiający
                  <select
                    value={dept}
                    onChange={(e) => {
                      setDept(e.target.value);
                      setPurchaseCategory('');
                      setLines([{ key: 1, productId: '' }]);
                    }}
                  >
                    {context.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {displayText(d.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label key={dept}>
                  Kategoria zakupów
                  <select
                    name="category"
                    required
                    value={purchaseCategory}
                    onChange={(e) => {
                      setPurchaseCategory(e.target.value);
                      setLines((old) => old.map((l) => ({ ...l, productId: '' })));
                    }}
                  >
                    <option value="">Wybierz kategorię</option>
                    {department?.rules.map((r) => (
                      <option key={r.id} value={r.categoryId}>
                        {r.category} · {r.maxAmount === null ? 'bez limitu' : r.maxAmount + ' PLN'}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Magazyn docelowy
                  <select name="warehouse" required={lines.some((l) => !!l.productId)}>
                    <option value="">Wybierz konkretny magazyn dostawy</option>
                    {context.warehouses?.map((w) => (
                      <option key={w.id} value={w.id}>
                        {displayText(w.name)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {lines.map((line, index) => {
                const product = context.products?.find((p) => p.id === Number(line.productId));
                const units = context.units.filter(
                  (u) =>
                    !product ||
                    u.id === product.baseUnitId ||
                    context.productUnits?.some(
                      (p) => p.productId === product.id && p.unitId === u.id,
                    ),
                );
                return (
                  <div className="order-line" key={line.key}>
                    <h3>Pozycja {index + 1}</h3>
                    <div className="form-grid">
                      <label>
                        Produkt z katalogu pozycji {index + 1}
                        <select
                          value={line.productId}
                          onChange={(e) =>
                            setLines((old) =>
                              old.map((l) =>
                                l.key === line.key ? { ...l, productId: e.target.value } : l,
                              ),
                            )
                          }
                        >
                          <option value="">Opis ręczny - bez ewidencji magazynowej</option>
                          {context.products
                            ?.filter((p) => p.purchasingCategoryId === Number(purchaseCategory))
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.sku} · {displayText(p.name)}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Opis pozycji {index + 1}
                        <input
                          key={line.productId}
                          name={'description-' + line.key}
                          required
                          maxLength={500}
                          defaultValue={product?.name || ''}
                          readOnly={!!product}
                        />
                      </label>
                      <label>
                        Ilość pozycji {index + 1}
                        <input
                          name={'quantity-' + line.key}
                          type="number"
                          required
                          min="0.000001"
                          step="0.000001"
                          defaultValue="1"
                        />
                      </label>
                      <label>
                        Jednostka pozycji {index + 1}
                        <select
                          key={line.productId}
                          name={'unit-' + line.key}
                          required
                          defaultValue={product?.baseUnitId}
                        >
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {displayText(u.name)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Cena jednostkowa PLN pozycji {index + 1}
                        <input
                          name={'price-' + line.key}
                          type="number"
                          required
                          min="0.0001"
                          step="0.0001"
                        />
                      </label>
                    </div>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setLines((items) => items.filter((i) => i.key !== line.key))}
                      >
                        Usuń pozycję {index + 1}
                      </button>
                    )}
                  </div>
                );
              })}
              <div className="actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={lines.length >= 50}
                  onClick={() =>
                    setLines((items) => [
                      ...items,
                      { key: Math.max(...items.map((i) => i.key)) + 1, productId: '' },
                    ])
                  }
                >
                  + Dodaj pozycję
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setCreating(false)}
                >
                  Anuluj
                </button>
                <button className="primary-button">Złóż do zatwierdzenia</button>
              </div>
            </fieldset>
          </form>
        </section>
      )}
      {!creating && selected && (
        <section className="panel">
          <div className="section-heading">
            <h2>{selected.number}</h2>
            <button
              className="secondary-button"
              onClick={() => {
                setSelected(null);
                setDetail(null);
              }}
            >
              Zamknij szczegóły
            </button>
          </div>
          {detail ? (
            <>
              {detail.destinationWarehouse?.map((w) => (
                <p className="muted" key={w.id}>
                  Magazyn docelowy: {displayText(w.name)}
                </p>
              ))}
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Opis</th>
                      <th>Zamówiono / odebrano</th>
                      <th>Cena jednostkowa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.lines.map((l, i) => (
                      <tr key={i}>
                        <td>
                          {displayText(l.description)}
                          {l.productSnapshot && (
                            <details>
                              <summary>Wariant z chwili zamówienia</summary>
                              {snapshotView(l.productSnapshot)}
                            </details>
                          )}
                        </td>
                        <td>
                          {l.quantity} {l.unit}
                          <small>
                            Odebrano: {l.received} {l.unit}
                          </small>
                        </td>
                        <td>{l.unitPrice} PLN</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {detail.decisions.map((d, i) => (
                <p key={i}>
                  {d.decision === 'APPROVE' ? 'Zatwierdzono' : 'Odrzucono'} · {d.decidedBy} ·{' '}
                  {new Date(
                    /(?:Z|[+-]\d{2}:\d{2})$/.test(d.decidedAt) ? d.decidedAt : d.decidedAt + 'Z',
                  ).toLocaleString('pl-PL')}{' '}
                  {displayText(d.comment && '· ' + d.comment)}
                </p>
              ))}
            </>
          ) : (
            <p>Ładowanie szczegółów…</p>
          )}
          {!!selected.canDecide && (
            <form onSubmit={decide}>
              <fieldset disabled={pending} className="form-grid">
                <label>
                  Decyzja
                  <select name="decision">
                    <option value="APPROVE">Zatwierdź</option>
                    <option value="REJECT">Odrzuć</option>
                  </select>
                </label>
                <label>
                  Uzasadnienie
                  <input name="comment" maxLength={1000} />
                </label>
                <button className="primary-button">Zapisz decyzję</button>
              </fieldset>
            </form>
          )}
        </section>
      )}
      {!creating && (
        <section className="panel">
          <h2>Dostępne zamówienia</h2>
          <label className="inventory-search">
            Magazyn dostawy
            <select
              value={warehouseFilter}
              onChange={(e) => {
                setWarehouseFilter(e.target.value);
                setSelected(null);
                setDetail(null);
              }}
            >
              <option value="">Wszystkie dostępne magazyny</option>
              {(context?.warehouses.length
                ? context.warehouses
                : Array.from(
                    new Map(
                      orders
                        .filter((o) => o.warehouseId)
                        .map((o) => [o.warehouseId, { id: o.warehouseId!, name: o.warehouse! }]),
                    ).values(),
                  )
              ).map((w) => (
                <option key={w.id} value={w.id}>
                  {displayText(w.name)}
                </option>
              ))}
            </select>
          </label>
          {!context ? (
            <p>Ładowanie…</p>
          ) : orders.length === 0 ? (
            <p className="empty-state">
              Brak dostępnych zamówień. Jeśli nie widzisz przycisku tworzenia, sprawdź stanowisko i
              zasady zakupów dla działu.
            </p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Numer / wnioskodawca</th>
                    <th>Dział / kategoria</th>
                    <th>Wartość</th>
                    <th>Status</th>
                    <th>Szczegóły</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <strong>{o.number}</strong>
                        <small>{o.requestedBy}</small>
                      </td>
                      <td>
                        {displayText(o.department)}
                        <small>{o.category || 'Brak przypisanej zasady'}</small>
                        <small>
                          Magazyn:{' '}
                          {o.warehouse || 'Nieprzypisany - nie rozliczy dostawy automatycznie'}
                        </small>
                      </td>
                      <td>
                        {o.totalAmount ?? 'Brak danych'} {o.currency}
                      </td>
                      <td>
                        {statusNames[o.status] || o.status}
                        {!!o.canDecide && <small>Przypisane do Twojej decyzji</small>}
                      </td>
                      <td>
                        <button className="secondary-button" onClick={() => open(o)}>
                          Szczegóły
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
