import { displayText } from '@/lib/displayText';
import { ToolAssignments } from './ToolAssignments';
import { QuickToolReturn } from './DeviceChecklist';
import { AssetKitProfile } from './AssetKitProfile';
import { WarehouseStructure, type Warehouse, type Sector } from './WarehouseStructure';
import { ReceiptDocuments } from './ReceiptDocuments';
import { IssueDocuments } from './IssueDocuments';
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Unit {
  id: number;
  code: string;
  name: string;
  decimalPlaces: number;
}
interface Category {
  id: number;
  code: string;
  name: string;
  purchasingCategoryId: number;
  purchasingCategory: string;
}
interface Definition {
  id: number;
  code: string;
  name: string;
  valueType: string;
}
interface Location {
  id: number;
  code: string;
  name: string;
  warehouse: string;
  warehouseId: number;
  canRead: boolean;
  canReceive: boolean;
  canIssue: boolean;
  canConfigureStock: boolean;
  canOrder: boolean;
}
interface Context {
  canManage: boolean;
  locations: Location[];
  warehouses: Warehouse[];
  structureLocations: Sector[];
  departments: { id: number; name: string }[];
  units: Unit[];
  categories: Category[];
  definitions: Definition[];
  categoryAttributes: { categoryId: number; attributeId: number; required: boolean }[];
  options: { id: number; attributeId: number; label: string }[];
  purchasingCategories: { id: number; name: string }[];
}
interface Product {
  id: number;
  sku: string;
  name: string;
  family: string;
  brand: string | null;
  tracking: string;
  active: boolean;
  category: string;
  unit: string;
  baseUnitId: number;
  categoryId: number;
}
interface ProductDetail {
  id: number;
  sku: string;
  name: string;
  family: string;
  brand: string | null;
  categoryId: number;
  baseUnitId: number;
  kind: string;
  returnable: boolean;
  description: string | null;
  active: boolean;
  version?: string;
  attributes: {
    attributeId: number;
    textValue: string | null;
    numberValue: number | null;
    booleanValue: boolean | null;
    optionId: number | null;
  }[];
  conversions: { unitId: number; baseQuantity: number; unit?: string }[];
}
interface StockMetric {
  id: number;
  sku: string;
  name: string;
  unit: string;
  baseUnitId: number;
  minimum: number | null;
  target: number | null;
  warehouseQuantity: number;
  incoming: number;
  suggested: number;
  lowStock: boolean;
  policyVersion: string | null;
  active: boolean;
}
interface Stock extends StockMetric {
  tracking: string;
  quantity: number;
}
interface Replenishment extends StockMetric {
  hasRule: boolean;
  units: { id: number; name: string; decimalPlaces: number; factor: number }[];
}
interface Delivery {
  orderId: number;
  number: string;
  version: string;
  lineId: number;
  productId: number;
  description: string;
  quantity: number;
  received: number;
  remaining: number;
  unit: string;
  tracking: string;
  sku: string;
}
interface Tool {
  needsAttention: boolean | number;
  id: number;
  tag: string;
  serialNumber: string | null;
  name: string;
  sku: string;
  status: string;
  version: string;
  assignedTo: string | null;
  kitSnapshot: string | null;
  accessoryNotes: string | null;
}
interface Lookup {
  id: number;
  sku: string;
  name: string;
  baseUnitId: number;
  tracking: string;
  unit: string;
}
type Tab =
  | 'catalog'
  | 'stock'
  | 'receipts'
  | 'issues'
  | 'tools'
  | 'assignments'
  | 'history'
  | 'locations'
  | 'settings';
const movement: Record<string, string> = {
  RECEIPT: 'Przyjęcie',
  ISSUE: 'Wydanie',
  RETURN: 'Zwrot',
  ADJUSTMENT: 'Korekta',
};
/**
 * Buduję widok katalogu i stanów magazynu i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function InventoryPage() {
  const [ctx, setCtx] = useState<Context | null>(null),
    [tab, setTab] = useState<Tab>('catalog'),
    [loc, setLoc] = useState(''),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(0),
    [products, setProducts] = useState<Product[]>([]),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(false),
    [detail, setDetail] = useState<ProductDetail | null>(null),
    [editing, setEditing] = useState(false);
  const [alerts, setAlerts] = useState<StockMetric[]>([]),
    [lowOnly, setLowOnly] = useState(false),
    [policy, setPolicy] = useState<StockMetric | null>(null),
    [minimum, setMinimum] = useState('0'),
    [target, setTarget] = useState('0'),
    [replenishment, setReplenishment] = useState<Replenishment | null>(null),
    [replenishUnit, setReplenishUnit] = useState(''),
    [replenishQty, setReplenishQty] = useState(''),
    [replenishPrice, setReplenishPrice] = useState('');
  const replenishNonce = useRef<string | null>(null);
  const [returnFilter, setReturnFilter] = useState('');
  const [kindFilter, setKindFilter] = useState(''),
    [categoryFilter, setCategoryFilter] = useState(''),
    [unitFilter, setUnitFilter] = useState(''),
    [powerFilter, setPowerFilter] = useState(''),
    [statusFilter, setStatusFilter] = useState(''),
    [rowsLoading, setRowsLoading] = useState(false);
  const filterQuery = new URLSearchParams({
    returnable: returnFilter,
    q: search,
    kind: kindFilter,
    categoryId: categoryFilter,
    unitId: unitFilter,
    powerSourceId: powerFilter,
  }).toString();
  const toolQuery = new URLSearchParams({
    returnable: returnFilter,
    q: search,
    kind: 'TOOL',
    categoryId: categoryFilter,
    unitId: unitFilter,
    powerSourceId: powerFilter,
    status: statusFilter,
  }).toString();
  const [stock, setStock] = useState<Stock[]>([]),
    [tools, setTools] = useState<Tool[]>([]),
    [deliveries, setDeliveries] = useState<Delivery[]>([]),
    [history, setHistory] = useState<{
      materials: Record<string, unknown>[];
      tools: Record<string, unknown>[];
    }>({ materials: [], tools: [] }),
    [people, setPeople] = useState<{ id: number; name: string }[]>([]);
  const [productForm, setProductForm] = useState({
      sku: '',
      name: '',
      family: '',
      brand: '',
      categoryId: '',
      baseUnitId: '',
      kind: 'MATERIAL',
      returnable: false,
      description: '',
      active: true,
    }),
    [values, setValues] = useState<Record<number, string | boolean>>({}),
    [conversions, setConversions] = useState<{ unitId: string; baseQuantity: string }[]>([]);
  const [issueCreating, setIssueCreating] = useState(false),
    [receiptCreating, setReceiptCreating] = useState(false);
  const productDialog = useRef<HTMLDialogElement>(null),
    productRequest = useRef(0);
  const [receiptFocus, setReceiptFocus] = useState<Lookup | null>(null);
  const [mappingCategory, setMappingCategory] = useState(''),
    [mappingExpected, setMappingExpected] = useState<number | null>(null);
  const [expandedKit, setExpandedKit] = useState<number | null>(null);
  const [kitProfile, setKitProfile] = useState<number | null>(null);
  const [toolAction, setToolAction] = useState<{ asset: Tool; action: 'issue' | 'return' } | null>(
    null,
  );
  const [selectedWarehouse, setSelectedWarehouse] = useState('');
  const warehouseRef = useRef('');
  /**
   * Zamykam kartę produktu i stan związany z jej edycją.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function closeProduct() {
    if (pending) {
      return;
    }
    productRequest.current++;
    setDetail(null);
    setEditing(false);
    setError('');
  }
  useEffect(() => {
    const dialog = productDialog.current;
    if ((detail || editing) && tab === 'catalog') {
      if (dialog && !dialog.open) {
        dialog.showModal();
      }
    } else if (dialog?.open) {
      dialog.close();
    }
  }, [detail, editing, tab]);
  const stockById = new Map(stock.map((p) => [p.id, p]));
  /**
   * Dobieram skrót znanej jednostki; dla pozostałych używam małej nazwy jednostki.
   * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu
   * @returns skrót lub nazwa jednostki, a przy jej braku pusty tekst
   */
  function unitLabel(id: number) {
    const u = ctx?.units.find((u) => u.id === id);
    return (
      (
        { PCS: 'szt.', KG: 'kg', L: 'l', M: 'm', M2: 'm²', BAG: 'worek', BOX: 'pud.' } as Record<
          string,
          string
        >
      )[u?.code || ''] ||
      u?.name.toLocaleLowerCase('pl') ||
      ''
    );
  }
  /**
   * Odświeżam dane katalogu i stanów magazynu.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function refresh() {
    setRevision((v) => v + 1);
  }
  useEffect(() => {
    let active = true;
    api<Context>('/inventory/context')
      .then((c) => {
        if (active) {
          const choices = c.warehouses.filter(
            (w) => w.canManage || c.locations.some((l) => l.warehouseId === w.id),
          );
          const wanted = choices.find((w) => w.id === Number(warehouseRef.current)) || choices[0];
          warehouseRef.current = String(wanted?.id || '');
          setSelectedWarehouse(warehouseRef.current);
          setCtx(c);
          setLoc((old) =>
            c.locations.some((l) => l.id === Number(old) && l.warehouseId === wanted?.id)
              ? old
              : String(c.locations.find((l) => l.warehouseId === wanted?.id)?.id || ''),
          );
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
  }, [revision]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      api<{ items: Product[]; total: number }>(
        '/inventory/products?page=' + page + '&' + filterQuery,
      )
        .then((p) => {
          if (active) {
            setProducts(p.items);
            setTotal(p.total);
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
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filterQuery, page, revision]);
  /**
   * Wybieram magazyn lub sektor i odświeżam zależne dane.
   * @param warehouseId identyfikator hali magazynowej
   * @param locationId identyfikator sektora magazynu
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function choosePlace(warehouseId: number, locationId?: number) {
    warehouseRef.current = String(warehouseId);
    setSelectedWarehouse(String(warehouseId));
    setLoc(
      String(locationId ?? ctx?.locations.find((l) => l.warehouseId === warehouseId)?.id ?? ''),
    );
    setReceiptFocus(null);
    setToolAction(null);
  }
  /**
   * Odświeżam strukturę magazynu i wybraną lokalizację po zapisie.
   * @param warehouseId identyfikator hali magazynowej
   * @param locationId identyfikator sektora magazynu
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function structureChanged(warehouseId?: number, locationId?: number) {
    if (warehouseId) {
      choosePlace(warehouseId, locationId);
    }
    refresh();
  }
  /**
   * Otwieram wskazaną sekcję interfejsu.
   * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function showTab(id: Tab) {
    setTab(id);
    if (id !== 'issues') {
      setIssueCreating(false);
    }
    if (id !== 'receipts') {
      setReceiptCreating(false);
    }
  }
  const location = ctx?.locations.find((l) => l.id === Number(loc));
  useEffect(() => {
    if (
      (['stock', 'tools', 'assignments', 'issues', 'history'].includes(tab) &&
        !location?.canRead) ||
      (tab === 'receipts' && !location?.canReceive)
    ) {
      setTab('catalog');
    }
  }, [tab, location?.canRead, location?.canReceive]);
  useEffect(() => {
    let active = true;
    setDeliveries([]);
    setPeople([]);
    setHistory({ materials: [], tools: [] });
    if (!loc || !location) {
      return;
    }
    const jobs: Promise<unknown>[] = [];
    if (location.canRead) {
      jobs.push(
        api<typeof history>('/inventory/history?locationId=' + loc).then((p) => {
          if (active) {
            setHistory(p);
          }
        }),
      );
    }
    if (location.canReceive) {
      jobs.push(
        api<Delivery[]>('/inventory/receivable-orders?locationId=' + loc).then((p) => {
          if (active) {
            setDeliveries(p);
          }
        }),
      );
    }
    if (location.canIssue) {
      jobs.push(
        api<typeof people>('/inventory/people?locationId=' + loc).then((p) => {
          if (active) {
            setPeople(p);
          }
        }),
      );
    }
    Promise.all(jobs).catch((e) => {
      if (active) {
        setError(e.message);
      }
    });
    return () => {
      active = false;
    };
  }, [loc, revision, location?.canRead, location?.canReceive, location?.canIssue]);
  useEffect(() => {
    if (tab !== 'stock' && tab !== 'tools' && tab !== 'catalog') {
      return;
    }
    let active = true;
    setRowsLoading(true);
    if (!loc || !location?.canRead) {
      setStock([]);
      setTools([]);
      setRowsLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const request =
        tab !== 'tools'
          ? api<Stock[]>('/inventory/stock?locationId=' + loc + '&' + filterQuery).then((p) => {
              if (active) {
                setStock(p);
              }
            })
          : api<Tool[]>('/inventory/assets?locationId=' + loc + '&' + toolQuery).then((p) => {
              if (active) {
                setTools(p);
              }
            });
      request
        .catch((e) => {
          if (active) {
            setError(e.message);
            setStock([]);
            setTools([]);
          }
        })
        .finally(() => {
          if (active) {
            setRowsLoading(false);
          }
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [tab, loc, revision, filterQuery, toolQuery, location?.canRead]);
  useEffect(() => {
    let active = true;
    setAlerts([]);
    setPolicy(null);
    setReplenishment(null);
    if (!loc || !location?.canRead) {
      return;
    }
    api<StockMetric[]>('/inventory/stock-alerts?locationId=' + loc)
      .then((r) => {
        if (active) {
          setAlerts(r);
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
  }, [loc, revision, location?.canRead]);
  useEffect(() => {
    replenishNonce.current = null;
  }, [replenishment, replenishUnit, replenishQty, replenishPrice]);
  const visibleStock = lowOnly ? stock.filter((p) => p.lowStock) : stock;
  /**
   * Wczytuję istniejącą regułę do formularza edycji.
   * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu
   * @returns Promise zakończenia operacji
   */
  async function editPolicy(id: number) {
    setError('');
    try {
      const p = await api<StockMetric>(
        '/inventory/products/' + id + '/stock-policy?locationId=' + loc,
      );
      setPolicy(p);
      setMinimum(String(p.minimum ?? 0));
      setTarget(String(p.target ?? 0));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się odczytać minimum.');
    }
  }
  /**
   * Zapisuję regułę zamówień lub dostępu z formularza.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function savePolicy(e: FormEvent) {
    e.preventDefault();
    if (!policy) {
      return;
    }
    setPending(true);
    setError('');
    try {
      await mutate('/inventory/products/' + policy.id + '/stock-policy?locationId=' + loc, {
        minimum,
        target,
        expectedVersion: policy.policyVersion,
      });
      setPolicy(null);
      setNotice('Zapisano minimum i stan docelowy dla całego magazynu.');
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać minimum.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Otwieram formularz uzupełnienia magazynu dla wskazanego produktu.
   * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu
   * @returns Promise zakończenia operacji
   */
  async function openReplenishment(id: number) {
    setError('');
    try {
      const r = await api<Replenishment>(
        '/inventory/replenishment?locationId=' + loc + '&productId=' + id,
      );
      setReplenishment(r);
      setReplenishUnit(String(r.baseUnitId));
      setReplenishQty(String(r.suggested));
      setReplenishPrice('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się przygotować zamówienia.');
    }
  }
  /**
   * Wysyłam zatwierdzoną propozycję zamówienia uzupełniającego.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function orderReplenishment(e: FormEvent) {
    e.preventDefault();
    if (!replenishment) {
      return;
    }
    setPending(true);
    setError('');
    replenishNonce.current ??= crypto.randomUUID();
    try {
      const r = await mutate<{ id: number; number?: string }>('/inventory/replenishment', {
        requestId: replenishNonce.current,
        productId: replenishment.id,
        locationId: Number(loc),
        unitId: Number(replenishUnit),
        quantity: replenishQty,
        unitPrice: replenishPrice,
      });
      setReplenishment(null);
      setNotice(
        'Utworzono zamówienie uzupełniające ' +
          (r.number || '#' + r.id) +
          '. Oczekuje na decyzję wskazanej księgowości.',
      );
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się złożyć zamówienia.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Otwieram szczegóły katalogu i stanów magazynu.
   * @param id identyfikator zasobu objętego operacją katalogu i stanów magazynu
   * @param edit stan lub tryb edycji
   * @returns Promise zakończenia operacji
   */
  async function open(id: number, edit = false) {
    const request = ++productRequest.current;
    setError('');
    try {
      const p = await api<ProductDetail>('/inventory/products/' + id);
      if (request !== productRequest.current) {
        return;
      }
      setDetail(p);
      setEditing(edit);
      if (edit) {
        fill(p);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się otworzyć produktu.');
    }
  }
  /**
   * Wypełniam formularz odczytanymi danymi.
   * @param p dane operacji opisane przez typ ProductDetail
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function fill(p: ProductDetail) {
    setProductForm({
      sku: p.sku,
      name: p.name,
      family: p.family,
      brand: p.brand || '',
      categoryId: String(p.categoryId),
      baseUnitId: String(p.baseUnitId),
      kind: p.kind,
      returnable: p.returnable,
      description: p.description || '',
      active: p.active,
    });
    const v: Record<number, string | boolean> = {};
    for (const a of p.attributes) {
      v[a.attributeId] =
        a.textValue ??
        (a.numberValue !== null
          ? String(a.numberValue)
          : a.booleanValue !== null
            ? a.booleanValue
            : a.optionId !== null
              ? String(a.optionId)
              : '');
    }
    setValues(v);
    setConversions(
      p.conversions
        .filter((c) => c.unitId !== p.baseUnitId)
        .map((c) => ({ unitId: String(c.unitId), baseQuantity: String(c.baseQuantity) })),
    );
  }
  /**
   * Przygotowuję pusty formularz nowego produktu.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function newProduct() {
    if (!ctx) {
      return;
    }
    productRequest.current++;
    setDetail(null);
    setEditing(true);
    setError('');
    setValues({});
    setConversions([]);
    setProductForm({
      sku: '',
      name: '',
      family: '',
      brand: '',
      categoryId: String(
        ctx.categories.find((c) => c.code === 'GK')?.id || ctx.categories[0]?.id || '',
      ),
      baseUnitId: String(ctx.units.find((u) => u.code === 'PCS')?.id || ''),
      kind: 'MATERIAL',
      returnable: false,
      description: '',
      active: true,
    });
  }
  /**
   * Sprawdzam formularz produktu i zapisuję jego dane w API.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    if (!ctx) {
      return;
    }
    setPending(true);
    setError('');
    try {
      const attrs = ctx.categoryAttributes
        .filter((a) => a.categoryId === Number(productForm.categoryId))
        .flatMap((link) => {
          const d = ctx.definitions.find((d) => d.id === link.attributeId);
          if (!d) {
            return [];
          }
          const value = values[d.id];
          if (d.valueType !== 'BOOLEAN' && (value === undefined || value === '')) {
            return [];
          }
          return [
            {
              attributeId: d.id,
              textValue: d.valueType === 'TEXT' ? String(value) : null,
              numberValue: d.valueType === 'NUMBER' ? String(value) : null,
              booleanValue: d.valueType === 'BOOLEAN' ? Boolean(value) : null,
              optionId: d.valueType === 'CHOICE' ? Number(value) : null,
            },
          ];
        });
      const p = await mutate<ProductDetail>(
        '/inventory/products' + (detail ? '/' + detail.id : ''),
        {
          ...productForm,
          brand: productForm.brand || null,
          description: productForm.description || null,
          categoryId: Number(productForm.categoryId),
          baseUnitId: Number(productForm.baseUnitId),
          attributes: attrs,
          conversions: conversions.map((c) => ({
            unitId: Number(c.unitId),
            baseQuantity: c.baseQuantity,
          })),
          expectedVersion: detail?.version,
        },
      );
      setDetail(p);
      setEditing(false);
      setNotice('Zapisano wariant produktu. Stan zmienia się wyłącznie przez operacje magazynowe.');
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać produktu.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Otwieram formularz nowego przyjęcia z wybranym produktem.
   * @param p dane operacji opisane przez typ Lookup
   * @returns Promise zakończenia operacji
   */
  async function startReceipt(p: Lookup) {
    if (!location?.canReceive || pending) {
      return;
    }
    setReceiptFocus(p);
    setReceiptCreating(true);
    setIssueCreating(false);
    setError('');
    setNotice('');
    setTab('receipts');
  }
  /**
   * Otwieram konfigurację wybranego elementu.
   * @param e zdarzenie interfejsu
   * @param path ścieżka pliku lub adres zasobu
   * @param body dane operacji opisane przez typ (f:FormData)=>unknown
   * @returns Promise zakończenia operacji
   */
  async function configure(
    e: FormEvent<HTMLFormElement>,
    path: string,
    body: (f: FormData) => unknown,
  ) {
    e.preventDefault();
    const form = e.currentTarget;
    setPending(true);
    setError('');
    try {
      await mutate('/inventory/' + path, body(new FormData(form)));
      form.reset();
      setNotice('Zapisano słownik magazynu.');
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
    } finally {
      setPending(false);
    }
  }
  /**
   * Renderuję markę i atrybuty produktu powiązanego z egzemplarzem oraz uwagi przy przyjęciu.
   * @param tool dane egzemplarza narzędzia
   * @returns fragment JSX z opisem wyposażenia albo komunikatem o braku opisu zestawu
   */
  function kit(tool: Tool) {
    try {
      const p = JSON.parse(tool.kitSnapshot || '{}') as {
        brand?: string;
        name?: string;
        attributes?: { name: string; value: string }[];
      };
      return (
        <>
          <p className="muted">Marka: {p.brand || 'nie podano'}</p>
          <dl className="tool-kit-summary">
            {p.attributes?.map((a, i) => (
              <div key={i}>
                <dt>{displayText(a.name)}</dt>
                <dd>
                  {displayText(
                    /^-?\d+(\.\d+)?$/.test(a.value)
                      ? Number(a.value).toLocaleString('pl-PL', { maximumFractionDigits: 6 })
                      : a.value,
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {tool.accessoryNotes && <p>Uwagi przy przyjęciu: {tool.accessoryNotes}</p>}
        </>
      );
    } catch {
      return <p className="muted">Brak opisu zestawu.</p>;
    }
  }
  const navGroups: { label: string; items: [Tab, string, boolean][] }[] = [
    {
      label: 'Zasoby',
      items: [
        ['catalog', 'Katalog produktów', true],
        ['stock', 'Stany towarów', !!location?.canRead],
        ['tools', 'Narzędzia', !!location?.canRead],
        ['assignments', 'Komu wydano', !!location?.canRead],
      ],
    },
    {
      label: 'Dokumenty i historia',
      items: [
        ['receipts', 'Przyjęcia', !!location?.canReceive],
        ['issues', 'Wydania', !!location?.canRead],
        ['history', 'Historia ruchów', !!location?.canRead],
      ],
    },
    {
      label: 'Ustawienia',
      items: [
        ['locations', 'Hale i sektory', !!ctx?.canManage],
        ['settings', 'Słowniki', !!ctx?.canManage],
      ],
    },
  ];
  const warehouseChoices =
      ctx?.warehouses.filter(
        (w) => w.canManage || ctx.locations.some((l) => l.warehouseId === w.id),
      ) || [],
    hall = warehouseChoices.find((w) => w.id === Number(selectedWarehouse)),
    sectorChoices = ctx?.locations.filter((l) => l.warehouseId === Number(selectedWarehouse)) || [];

  return (
    <>
      <p className="eyebrow">MATERIAŁY, NARZĘDZIA I DOSTAWY</p>
      <div className="section-heading">
        <h1>Magazyn</h1>
        <div className="inventory-header-actions">
          {location?.canReceive && (
            <button
              className="primary-button"
              disabled={pending}
              onClick={() => {
                setReceiptFocus(null);
                setReceiptCreating(true);
                setIssueCreating(false);
                setTab('receipts');
                setError('');
                setNotice('');
              }}
            >
              + Nowe przyjęcie
            </button>
          )}
          {location?.canIssue && location.canRead && (
            <button
              className="primary-button"
              disabled={pending}
              onClick={() => {
                setReceiptCreating(false);
                setTab('issues');
                setIssueCreating(true);
                setError('');
                setNotice('');
              }}
            >
              + Nowe wydanie
            </button>
          )}
          {ctx?.canManage && (
            <button
              className="secondary-button"
              disabled={pending}
              onClick={() => {
                setIssueCreating(false);
                setReceiptCreating(false);
                setTab('catalog');
                newProduct();
              }}
            >
              + Nowy produkt / wariant
            </button>
          )}
        </div>
      </div>
      <p className="muted">
        Każdy wariant ma własny SKU. Przyjęcie dostawy zwiększa stan; samo zatwierdzenie zamówienia
        nie zmienia ilości w magazynie.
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
      {!ctx ? (
        <p>
          {displayText(
            error
              ? 'Sprawdź uprawnienia magazynowe lub możliwość tworzenia zamówień.'
              : 'Ładowanie magazynu…',
          )}
        </p>
      ) : (
        <>
          <section className="inventory-workspace-bar" aria-label="Wybrane miejsce pracy">
            <div className="inventory-place-heading">
              <div>
                <h2>Miejsce pracy</h2>
                <p>Wybierz halę i sektor. Stany i dokumenty dotyczą wskazanego miejsca.</p>
              </div>
              {ctx.canManage && (
                <button
                  className="secondary-button"
                  disabled={pending || issueCreating || receiptCreating}
                  onClick={() => showTab('locations')}
                >
                  Zarządzaj halami i sektorami
                </button>
              )}
            </div>
            {warehouseChoices.length > 0 ? (
              <>
                <div className="inventory-place-selectors">
                  <label>
                    Hala / magazyn
                    <select
                      disabled={pending || issueCreating || receiptCreating}
                      value={selectedWarehouse}
                      onChange={(e) => choosePlace(Number(e.target.value))}
                    >
                      {warehouseChoices.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {displayText(w.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="inventory-place-arrow" aria-hidden="true">
                    →
                  </span>
                  <label>
                    Sektor / strefa
                    <select
                      disabled={
                        pending || issueCreating || receiptCreating || sectorChoices.length === 0
                      }
                      value={loc}
                      onChange={(e) =>
                        choosePlace(Number(selectedWarehouse), Number(e.target.value))
                      }
                    >
                      {sectorChoices.length === 0 && (
                        <option value="">Brak dostępnych sektorów</option>
                      )}
                      {sectorChoices.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.code} · {displayText(l.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {location ? (
                  <p className="inventory-place-current">
                    Wybrane miejsce: <strong>{displayText(hall?.name)}</strong>
                    <span aria-hidden="true"> / </span>
                    <strong>{displayText(location.name)}</strong>
                  </p>
                ) : (
                  <p className="muted">
                    {hall?.canManage
                      ? 'Dodaj sektor w tej hali lub sprawdź prawa do operacji magazynowych.'
                      : 'Nie masz dostępu do sektorów tej hali.'}
                  </p>
                )}
              </>
            ) : (
              <p className="muted">
                Brak udostępnionych hal i sektorów. Skontaktuj się z administratorem, aby uzyskać
                dostęp do stanów i operacji.
              </p>
            )}
          </section>
          <nav className="inventory-nav-groups" aria-label="Widoki magazynu">
            {navGroups
              .filter((g) => g.items.some((t) => t[2]))
              .map((g) => (
                <div key={g.label} className="inventory-nav-group">
                  <span className="inventory-nav-caption">{displayText(g.label)}</span>
                  <div>
                    {g.items
                      .filter((t) => t[2])
                      .map(([id, name]) => (
                        <button
                          key={id}
                          className={tab === id ? 'active' : ''}
                          aria-current={tab === id ? 'page' : undefined}
                          disabled={pending}
                          onClick={() => showTab(id)}
                        >
                          {displayText(name)}
                        </button>
                      ))}
                  </div>
                </div>
              ))}
          </nav>
          {tab === 'locations' && ctx.canManage && (
            <WarehouseStructure
              warehouses={ctx.warehouses}
              sectors={ctx.structureLocations}
              departments={ctx.departments}
              selectedWarehouse={selectedWarehouse}
              operationalLocations={ctx.locations.map((l) => l.id)}
              onChanged={structureChanged}
              onSelect={(w, l) => {
                choosePlace(w, l);
                const place = ctx.locations.find((p) => p.id === l);
                showTab(place?.canRead ? 'stock' : place?.canReceive ? 'receipts' : 'catalog');
              }}
              onBusyChange={setPending}
            />
          )}

          {alerts.length > 0 && (
            <section className="stock-warning" aria-label="Niskie stany magazynowe">
              <div className="section-heading">
                <h2>Uwaga: niski stan {alerts.length} produktów</h2>
                <button
                  className="secondary-button"
                  onClick={() => {
                    setTab('stock');
                    setSearch('');
                    setReturnFilter('');
                    setKindFilter('');
                    setCategoryFilter('');
                    setUnitFilter('');
                    setPowerFilter('');
                    setLowOnly(true);
                    setPage(0);
                  }}
                >
                  Pokaż braki
                </button>
              </div>
              <p>
                Ostrzeżenie dotyczy całego magazynu, niezależnie od wybranej lokalizacji i filtrów.
                Otwarte zamówienia uwzględniamy w ilości do uzupełnienia.
              </p>
              <details>
                <summary>Produkty wymagające uwagi</summary>
                <ul className="stock-alert-list">
                  {alerts.map((a) => (
                    <li key={a.id}>
                      <div>
                        <strong>{displayText(a.name)}</strong>
                        <small>
                          Dostępne: {a.warehouseQuantity} {a.unit} · minimum: {a.minimum} · w
                          zamówieniach: {a.incoming}
                        </small>
                      </div>
                      {location?.canOrder && a.active && a.suggested > 0 ? (
                        <button
                          className="secondary-button"
                          disabled={pending}
                          onClick={() => void openReplenishment(a.id)}
                        >
                          Zamów uzupełnienie
                        </button>
                      ) : a.suggested <= 0 ? (
                        <span>Uzupełnienie jest już zamówione</span>
                      ) : (
                        <span>Przekaż do osoby uprawnionej do zakupów</span>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          )}
          {policy && (
            <section className="panel">
              <h2>Minimum: {displayText(policy.name)}</h2>
              <p className="muted">
                Próg dotyczy sumy dostępnego towaru we wszystkich lokalizacjach magazynu{' '}
                {location?.warehouse}. Wartości podaj w jednostce: {policy.unit}. Minimum 0 wyłącza
                ostrzeżenia.
              </p>
              <form onSubmit={savePolicy}>
                <fieldset disabled={pending} className="form-grid">
                  <label>
                    Stan minimalny
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.000001"
                      value={minimum}
                      onChange={(e) => setMinimum(e.target.value)}
                    />
                  </label>
                  <label>
                    Stan docelowy po uzupełnieniu
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.000001"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    />
                  </label>
                </fieldset>
                <div className="actions">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={pending}
                    onClick={() => setPolicy(null)}
                  >
                    Anuluj
                  </button>
                  <button className="primary-button" disabled={pending}>
                    Zapisz minimum
                  </button>
                </div>
              </form>
            </section>
          )}
          {replenishment && (
            <section className="panel">
              <h2>Uzupełnienie: {displayText(replenishment.name)}</h2>
              <p className="muted">
                Dostępne w magazynie: {replenishment.warehouseQuantity} {replenishment.unit} ·
                docelowo: {replenishment.target} · otwarte zamówienia: {replenishment.incoming} · do
                uzupełnienia: {replenishment.suggested} {replenishment.unit}.
              </p>
              {!replenishment.hasRule && (
                <p className="warning-banner">
                  Brak aktywnej zasady zakupów dla kategorii produktu i działu magazynu.
                  Administrator musi ją skonfigurować przed złożeniem zamówienia.
                </p>
              )}
              <form onSubmit={orderReplenishment}>
                <fieldset disabled={pending} className="form-grid">
                  <label>
                    Jednostka zamówienia
                    <select
                      value={replenishUnit}
                      onChange={(e) => {
                        setReplenishUnit(e.target.value);
                        const u = replenishment.units.find((u) => u.id === Number(e.target.value));
                        if (u) {
                          setReplenishQty(
                            String(
                              Math.floor(
                                (replenishment.suggested / u.factor) * 10 ** u.decimalPlaces,
                              ) /
                                10 ** u.decimalPlaces,
                            ),
                          );
                        }
                      }}
                    >
                      {replenishment.units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {displayText(u.name)} · 1 = {u.factor} {replenishment.unit}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Ilość
                    <input
                      required
                      type="number"
                      min="0.000001"
                      step="0.000001"
                      value={replenishQty}
                      onChange={(e) => setReplenishQty(e.target.value)}
                    />
                  </label>
                  <label>
                    Cena jednostkowa PLN
                    <input
                      required
                      type="number"
                      min="0.0001"
                      step="0.0001"
                      value={replenishPrice}
                      onChange={(e) => setReplenishPrice(e.target.value)}
                    />
                  </label>
                </fieldset>
                <p className="muted">
                  Wniosek trafi do zatwierdzenia według istniejących zasad zakupów. Cena jest za
                  wybraną jednostkę; towar pojawi się w stanie dopiero po przyjęciu dostawy.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={pending}
                    onClick={() => setReplenishment(null)}
                  >
                    Anuluj
                  </button>
                  <button
                    className="primary-button"
                    disabled={pending || !replenishment.hasRule || replenishment.suggested <= 0}
                  >
                    Złóż zamówienie uzupełniające
                  </button>
                </div>
              </form>
            </section>
          )}
          {['catalog', 'stock', 'tools'].includes(tab) && (
            <section className="panel inventory-filter-panel" aria-label="Filtry magazynu">
              <div className="inventory-filter-heading">
                <h2>Filtruj {tab === 'tools' ? 'narzędzia' : 'produkty'}</h2>
                <button
                  className="secondary-button"
                  disabled={
                    !returnFilter &&
                    !search &&
                    !kindFilter &&
                    !categoryFilter &&
                    !unitFilter &&
                    !powerFilter &&
                    !statusFilter
                  }
                  onClick={() => {
                    setSearch('');
                    setReturnFilter('');
                    setKindFilter('');
                    setCategoryFilter('');
                    setUnitFilter('');
                    setPowerFilter('');
                    setStatusFilter('');
                    setPage(0);
                  }}
                >
                  Wyczyść filtry
                </button>
              </div>
              <div className="inventory-filter-grid">
                <label className="inventory-filter-search">
                  Szukaj
                  <input
                    type="search"
                    maxLength={200}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(0);
                    }}
                    placeholder={displayText(
                      tab === 'tools'
                        ? 'Nazwa, numer narzędzia, pracownik…'
                        : 'Nazwa, SKU, marka lub cechy…',
                    )}
                  />
                </label>
                {tab !== 'tools' && (
                  <label>
                    Typ produktu
                    <select
                      value={kindFilter}
                      onChange={(e) => {
                        setKindFilter(e.target.value);
                        if (e.target.value === 'MATERIAL') {
                          setPowerFilter('');
                        }
                        setPage(0);
                      }}
                    >
                      <option value="">Materiały i narzędzia</option>
                      <option value="MATERIAL">Materiały</option>
                      <option value="TOOL">Narzędzia</option>
                    </select>
                  </label>
                )}
                <label>
                  Sposób użytkowania
                  <select
                    value={returnFilter}
                    onChange={(e) => {
                      setReturnFilter(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="">Wszystkie produkty</option>
                    <option value="true">Do zwrotu</option>
                    <option value="false">Zużywalne</option>
                  </select>
                </label>
                <label>
                  Kategoria
                  <select
                    value={categoryFilter}
                    onChange={(e) => {
                      setCategoryFilter(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="">Wszystkie kategorie</option>
                    {ctx.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {displayText(c.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Jednostka / opakowanie
                  <select
                    value={unitFilter}
                    onChange={(e) => {
                      setUnitFilter(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="">Wszystkie jednostki</option>
                    {ctx.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {displayText(u.name)}
                      </option>
                    ))}
                  </select>
                </label>
                {(tab === 'tools' || kindFilter !== 'MATERIAL') && (
                  <label>
                    Zasilanie narzędzia
                    <select
                      value={powerFilter}
                      onChange={(e) => {
                        setPowerFilter(e.target.value);
                        setPage(0);
                      }}
                    >
                      <option value="">Każdy sposób zasilania</option>
                      {ctx.options
                        .filter(
                          (o) =>
                            o.attributeId ===
                            ctx.definitions.find((d) => d.code === 'POWER_SOURCE')?.id,
                        )
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {displayText(o.label)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {tab === 'tools' && (
                  <label>
                    Dostępność
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                      <option value="">Wszystkie statusy</option>
                      <option value="AVAILABLE">Dostępne</option>
                      <option value="ISSUED">Wydane pracownikom</option>
                      <option value="SERVICE">W magazynie - wymaga uwagi</option>
                    </select>
                  </label>
                )}
              </div>
              <p className="muted inventory-filter-help">
                Filtry łączą się z wyszukiwaniem. Opakowanie, np. worek lub pudełko, obejmuje
                również przeliczniki produktu.
                {tab === 'tools'
                  ? ' Zasilanie jest sprawdzane według wyposażenia przyjętego egzemplarza.'
                  : ''}
              </p>
            </section>
          )}
          {tab === 'catalog' && (
            <>
              <section className="panel">
                {loading ? (
                  <p role="status">Ładowanie katalogu…</p>
                ) : products.length === 0 ? (
                  <p className="empty-state">
                    Brak produktów spełniających wybrane filtry. Zmień kryteria lub dodaj nowy
                    wariant.
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Rodzina / SKU</th>
                          <th>Produkt i marka</th>
                          <th>Typ / jednostka</th>
                          <th>Dostępne w lokalizacji</th>
                          <th>Akcje</th>
                        </tr>
                      </thead>
                      <tbody>
                        {products.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <strong>{p.family}</strong>
                              <small>{p.sku}</small>
                            </td>
                            <td>
                              {displayText(p.name)}
                              <small>
                                {p.brand || 'Marka niepodana'} · {p.category}
                              </small>
                            </td>
                            <td>
                              <span className="inventory-type-unit">
                                {p.tracking === 'SERIAL' ? 'Narzędzie' : 'Materiał'} |{' '}
                                {p.unit.toLocaleLowerCase('pl')}
                              </span>
                              {!p.active && <small>Nieaktywny</small>}
                            </td>
                            <td>
                              {location?.canRead ? (
                                <>
                                  <strong className="inventory-stock-count">
                                    {rowsLoading
                                      ? '…'
                                      : (stockById.get(p.id)?.quantity ?? 0).toLocaleString(
                                          'pl-PL',
                                        )}{' '}
                                    {unitLabel(p.baseUnitId)}
                                  </strong>
                                  <small>Stan dostępny</small>
                                </>
                              ) : (
                                <span className="muted">Brak dostępu do stanu</span>
                              )}
                            </td>
                            <td>
                              <div className="inventory-row-actions">
                                {location?.canReceive &&
                                  (p.active || deliveries.some((d) => d.productId === p.id)) && (
                                    <button
                                      className="secondary-button"
                                      disabled={pending}
                                      onClick={() => void startReceipt(p)}
                                    >
                                      Przyjmij towar
                                    </button>
                                  )}
                                <button
                                  className="secondary-button"
                                  onClick={() => void open(p.id)}
                                >
                                  Karta produktu
                                </button>
                                {ctx.canManage && (
                                  <button
                                    className="secondary-button"
                                    onClick={() => void open(p.id, true)}
                                  >
                                    Edytuj
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="pagination">
                  <button
                    className="secondary-button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Poprzednia
                  </button>
                  <span>
                    Strona {page + 1} · Produkty: {total}
                  </span>
                  <button
                    className="secondary-button"
                    disabled={(page + 1) * 20 >= total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Następna
                  </button>
                </div>
              </section>
              <dialog
                ref={productDialog}
                className="inventory-product-dialog"
                aria-labelledby="inventory-product-dialog-title"
                onCancel={(e) => {
                  e.preventDefault();
                  closeProduct();
                }}
              >
                <div className="inventory-product-dialog-header">
                  <h2 id="inventory-product-dialog-title">
                    {editing ? (detail ? 'Edytuj produkt' : 'Nowy produkt') : 'Karta produktu'}
                  </h2>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={pending}
                    onClick={closeProduct}
                  >
                    Zamknij
                  </button>
                </div>
                {error && (
                  <p className="form-error product-dialog-error" role="alert">
                    {displayText(error)}
                  </p>
                )}
                {editing ? (
                  <section className="panel">
                    <h2>{detail ? 'Edycja wariantu' : 'Nowy wariant produktu'}</h2>
                    <form onSubmit={saveProduct}>
                      <fieldset disabled={pending}>
                        <div className="form-grid">
                          <label>
                            Rodzina produktu *
                            <input
                              required
                              maxLength={160}
                              value={productForm.family}
                              onChange={(e) =>
                                setProductForm((p) => ({ ...p, family: e.target.value }))
                              }
                              placeholder="Płyta GK / wkręt / cement / wiertarka"
                            />
                          </label>
                          <label>
                            SKU - unikalny kod wariantu *
                            <input
                              required
                              pattern="[A-Za-z0-9._/-]{1,80}"
                              value={productForm.sku}
                              onChange={(e) =>
                                setProductForm((p) => ({ ...p, sku: e.target.value }))
                              }
                            />
                          </label>
                          <label>
                            Nazwa wariantu *
                            <input
                              required
                              maxLength={250}
                              value={productForm.name}
                              onChange={(e) =>
                                setProductForm((p) => ({ ...p, name: e.target.value }))
                              }
                              placeholder="Np. Płyta GK zielona 12,5 mm"
                            />
                          </label>
                          <label>
                            Marka
                            <input
                              maxLength={120}
                              value={productForm.brand}
                              onChange={(e) =>
                                setProductForm((p) => ({ ...p, brand: e.target.value }))
                              }
                            />
                          </label>
                          <label>
                            Typ
                            <select
                              value={productForm.kind}
                              onChange={(e) => {
                                const kind = e.target.value;
                                setProductForm((p) => ({
                                  ...p,
                                  kind,
                                  ...(kind === 'TOOL'
                                    ? {
                                        categoryId: String(
                                          ctx.categories.find((c) => c.code === 'TOOLS')?.id ||
                                            p.categoryId,
                                        ),
                                        baseUnitId: String(
                                          ctx.units.find((u) => u.code === 'PCS')?.id ||
                                            p.baseUnitId,
                                        ),
                                      }
                                    : {}),
                                }));
                                setValues({});
                                setConversions([]);
                              }}
                            >
                              <option value="MATERIAL">Materiał - ilościowo</option>
                              <option value="TOOL">Narzędzie - pojedyncze egzemplarze</option>
                            </select>
                          </label>
                          <label>
                            Kategoria *
                            <select
                              required
                              value={productForm.categoryId}
                              onChange={(e) => {
                                setProductForm((p) => ({ ...p, categoryId: e.target.value }));
                                setValues({});
                              }}
                            >
                              {ctx.categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {displayText(c.name)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Jednostka podstawowa *
                            <select
                              required
                              value={productForm.baseUnitId}
                              onChange={(e) =>
                                setProductForm((p) => ({ ...p, baseUnitId: e.target.value }))
                              }
                            >
                              {ctx.units
                                .filter((u) => productForm.kind !== 'TOOL' || u.code === 'PCS')
                                .map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {displayText(u.name)}
                                  </option>
                                ))}
                            </select>
                          </label>
                          <label>
                            Sposób użytkowania
                            <select
                              disabled={productForm.kind === 'TOOL'}
                              value={
                                productForm.kind === 'TOOL' || productForm.returnable
                                  ? 'RETURNABLE'
                                  : 'CONSUMABLE'
                              }
                              onChange={(e) =>
                                setProductForm((p) => ({
                                  ...p,
                                  returnable: e.target.value === 'RETURNABLE',
                                }))
                              }
                            >
                              <option value="CONSUMABLE">
                                Zużywalne - np. klipsy (możliwy zwrot niewykorzystanych)
                              </option>
                              <option value="RETURNABLE">
                                Do zwrotu - np. kliny lub narzędzia
                              </option>
                            </select>
                          </label>
                          <label>
                            Opis
                            <textarea
                              maxLength={2000}
                              value={productForm.description}
                              onChange={(e) =>
                                setProductForm((p) => ({ ...p, description: e.target.value }))
                              }
                            />
                          </label>
                        </div>
                        <h3>Cechy wariantu i wyposażenie</h3>
                        <div className="form-grid">
                          {ctx.categoryAttributes
                            .filter((a) => a.categoryId === Number(productForm.categoryId))
                            .map((link) => {
                              const d = ctx.definitions.find((d) => d.id === link.attributeId);
                              if (!d) {
                                return null;
                              }
                              return d.valueType === 'BOOLEAN' ? (
                                <label className="inventory-feature" key={d.id}>
                                  <input
                                    type="checkbox"
                                    checked={Boolean(values[d.id])}
                                    onChange={(e) =>
                                      setValues((v) => ({ ...v, [d.id]: e.target.checked }))
                                    }
                                  />
                                  {displayText(d.name)} · {values[d.id] ? 'Tak' : 'Nie'}
                                </label>
                              ) : (
                                <label key={d.id}>
                                  {displayText(d.name)}
                                  {link.required ? ' *' : ''}
                                  {d.valueType === 'CHOICE' ? (
                                    <select
                                      required={link.required}
                                      value={String(values[d.id] ?? '')}
                                      onChange={(e) =>
                                        setValues((v) => ({ ...v, [d.id]: e.target.value }))
                                      }
                                    >
                                      <option value="">Wybierz</option>
                                      {ctx.options
                                        .filter((o) => o.attributeId === d.id)
                                        .map((o) => (
                                          <option key={o.id} value={o.id}>
                                            {displayText(o.label)}
                                          </option>
                                        ))}
                                    </select>
                                  ) : (
                                    <input
                                      required={link.required}
                                      type={d.valueType === 'NUMBER' ? 'number' : 'text'}
                                      min={d.valueType === 'NUMBER' ? 0 : undefined}
                                      step={d.valueType === 'NUMBER' ? '0.000001' : undefined}
                                      maxLength={1000}
                                      value={String(values[d.id] ?? '')}
                                      onChange={(e) =>
                                        setValues((v) => ({ ...v, [d.id]: e.target.value }))
                                      }
                                    />
                                  )}
                                </label>
                              );
                            })}
                        </div>
                        {productForm.kind === 'MATERIAL' && (
                          <>
                            <h3>Opakowania i przeliczniki</h3>
                            <p className="muted">
                              Np. jednostka podstawowa kg, a 1 worek = 25 kg; lub sztuka i 1 pudełko
                              = 1000 sztuk. Zamówienie zachowa przelicznik z chwili złożenia.
                            </p>
                            {conversions.map((c, i) => (
                              <div className="inventory-conversion" key={i}>
                                <label>
                                  Jednostka opakowania
                                  <select
                                    required
                                    value={c.unitId}
                                    onChange={(e) =>
                                      setConversions((old) =>
                                        old.map((x, j) =>
                                          i === j ? { ...x, unitId: e.target.value } : x,
                                        ),
                                      )
                                    }
                                  >
                                    <option value="">Wybierz</option>
                                    {ctx.units
                                      .filter((u) => u.id !== Number(productForm.baseUnitId))
                                      .map((u) => (
                                        <option key={u.id} value={u.id}>
                                          {displayText(u.name)}
                                        </option>
                                      ))}
                                  </select>
                                </label>
                                <label>
                                  Ile jednostek podstawowych
                                  <input
                                    type="number"
                                    required
                                    min="0.000001"
                                    step="0.000001"
                                    value={c.baseQuantity}
                                    onChange={(e) =>
                                      setConversions((old) =>
                                        old.map((x, j) =>
                                          i === j ? { ...x, baseQuantity: e.target.value } : x,
                                        ),
                                      )
                                    }
                                  />
                                </label>
                                <button
                                  type="button"
                                  className="secondary-button"
                                  onClick={() =>
                                    setConversions((old) => old.filter((_, j) => i !== j))
                                  }
                                >
                                  Usuń przelicznik
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={conversions.length >= 10}
                              onClick={() =>
                                setConversions((old) => [...old, { unitId: '', baseQuantity: '1' }])
                              }
                            >
                              + Dodaj opakowanie
                            </button>
                          </>
                        )}
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={productForm.active}
                            onChange={(e) =>
                              setProductForm((p) => ({ ...p, active: e.target.checked }))
                            }
                          />
                          Aktywny w katalogu zakupów
                        </label>
                      </fieldset>
                      <div className="actions">
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={pending}
                          onClick={() => setEditing(false)}
                        >
                          Anuluj edycję produktu
                        </button>
                        <button className="primary-button" disabled={pending}>
                          Zapisz wariant
                        </button>
                      </div>
                    </form>
                  </section>
                ) : (
                  detail && (
                    <section className="panel">
                      <div className="section-heading">
                        <h2>{displayText(detail.name)}</h2>
                        <>
                          {ctx.canManage && (
                            <button
                              className="secondary-button"
                              onClick={() => {
                                fill(detail);
                                setEditing(true);
                              }}
                            >
                              Edytuj produkt
                            </button>
                          )}
                        </>
                      </div>
                      <p>
                        {detail.sku} · {detail.family} · {detail.brand || 'Marka niepodana'}
                      </p>
                      <p className="muted">{displayText(detail.description)}</p>
                      <dl className="inventory-attributes">
                        {detail.attributes.map((a) => {
                          const d = ctx.definitions.find((d) => d.id === a.attributeId);
                          return (
                            <div key={a.attributeId}>
                              <dt>{displayText(d?.name)}</dt>
                              <dd>
                                {displayText(
                                  a.textValue ??
                                    a.numberValue ??
                                    (a.booleanValue !== null
                                      ? a.booleanValue
                                        ? 'Tak'
                                        : 'Nie'
                                      : ctx.options.find((o) => o.id === a.optionId)?.label),
                                )}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                      <p className="muted">
                        Sposób użytkowania:{' '}
                        {detail.returnable
                          ? 'Do zwrotu'
                          : 'Zużywalne; możliwy zwrot niewykorzystanej ilości'}
                      </p>
                      <h3>Jednostki i opakowania</h3>
                      {location?.canConfigureStock && (
                        <button
                          className="secondary-button"
                          onClick={() => {
                            const id = detail.id;
                            closeProduct();
                            void editPolicy(id);
                          }}
                        >
                          Ustaw minimum magazynowe
                        </button>
                      )}
                      {detail.conversions.map((c) => (
                        <p className="muted" key={c.unitId}>
                          1 {c.unit} = {c.baseQuantity}{' '}
                          {displayText(ctx.units.find((u) => u.id === detail.baseUnitId)?.name)}
                        </p>
                      ))}
                    </section>
                  )
                )}
              </dialog>
            </>
          )}
          {tab === 'stock' && (
            <section className="panel">
              <h2>Stan dostępny w lokalizacji</h2>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={lowOnly}
                  onChange={(e) => setLowOnly(e.target.checked)}
                />
                Tylko poniżej lub na poziomie minimum
              </label>
              <p className="muted" role="status">
                Pozycje: {rowsLoading ? '…' : visibleStock.length}
              </p>
              {rowsLoading ? (
                <p role="status">Ładowanie stanów…</p>
              ) : visibleStock.length === 0 ? (
                <p className="empty-state">Brak stanów spełniających filtry w tej lokalizacji.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Produkt / SKU</th>
                        <th>Dostępne w lokalizacji</th>
                        <th>Minimum / cały magazyn</th>
                        <th>Akcja</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleStock.map((p) => (
                        <tr key={p.id}>
                          <td>
                            {displayText(p.name)}
                            <small>{p.sku}</small>
                          </td>
                          <td>
                            {p.quantity} {p.unit}
                          </td>
                          <td>
                            <span className={p.lowStock ? 'stock-low-badge' : ''}>
                              {p.minimum ?? 'Nie ustawiono'}
                              {p.minimum !== null ? ' / ' + p.warehouseQuantity + ' ' + p.unit : ''}
                            </span>
                            <small>
                              W zamówieniach: {p.incoming} {p.unit}
                            </small>
                            {p.lowStock && <small>Niski stan magazynowy</small>}
                          </td>
                          <td>
                            <div className="inventory-row-actions">
                              {location?.canReceive &&
                                (p.active || deliveries.some((d) => d.productId === p.id)) && (
                                  <button
                                    className="secondary-button"
                                    disabled={pending}
                                    onClick={() => void startReceipt(p)}
                                  >
                                    Przyjmij towar
                                  </button>
                                )}
                              {location?.canConfigureStock && (
                                <button
                                  className="secondary-button"
                                  onClick={() => void editPolicy(p.id)}
                                >
                                  Ustaw minimum
                                </button>
                              )}
                              {p.lowStock && p.active && p.suggested > 0 && location?.canOrder && (
                                <button
                                  className="secondary-button"
                                  disabled={pending}
                                  onClick={() => void openReplenishment(p.id)}
                                >
                                  Zamów uzupełnienie
                                </button>
                              )}
                              {p.tracking === 'SERIAL' && (
                                <button
                                  className="secondary-button"
                                  disabled={pending}
                                  onClick={() => {
                                    setSearch(p.sku);
                                    setTab('tools');
                                  }}
                                >
                                  Egzemplarze
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          {tab === 'issues' && location?.canRead && (
            <IssueDocuments
              key={loc}
              locationId={loc}
              creating={issueCreating}
              canIssue={location.canIssue}
              units={ctx.units}
              onCreatingChange={setIssueCreating}
              onBusyChange={setPending}
              onSaved={refresh}
              revision={revision}
            />
          )}
          {tab === 'receipts' && location?.canReceive && (
            <ReceiptDocuments
              key={loc}
              locationId={loc}
              creating={receiptCreating}
              initialProduct={receiptFocus}
              units={ctx.units}
              onCreatingChange={setReceiptCreating}
              onBusyChange={setPending}
              onSaved={refresh}
              revision={revision}
            />
          )}
          {kitProfile !== null && (
            <AssetKitProfile
              key={kitProfile}
              assetId={kitProfile}
              canManage={!!location?.canReceive}
              onClose={() => setKitProfile(null)}
              onChanged={refresh}
            />
          )}
          {tab === 'tools' && (
            <section className="panel">
              <h2>Egzemplarze narzędzi</h2>
              {tools.some((t) => t.needsAttention) && (
                <p className="warning-banner" role="status">
                  ● Niektóre urządzenia wymagają uwagi. Zestaw jest niekompletny lub urządzenie
                  wymaga sprawdzenia. Zwrot z brakami trafia do magazynu z blokadą kolejnego
                  wydania. Otwórz zestaw, aby uzupełnić brakujące elementy.
                </p>
              )}
              <p className="muted">
                Materiały i narzędzia wydasz wspólnie przyciskiem „Nowe wydanie” u góry magazynu.
                Tutaj przyjmiesz zwrot konkretnego egzemplarza.
              </p>
              <p className="muted" role="status">
                Egzemplarze: {rowsLoading ? '…' : tools.length}
              </p>
              {rowsLoading ? (
                <p role="status">Ładowanie narzędzi…</p>
              ) : tools.length === 0 ? (
                <p className="empty-state">Brak egzemplarzy spełniających wybrane filtry.</p>
              ) : (
                <div className="table-scroll">
                  <table className="tool-table">
                    <thead>
                      <tr>
                        <th>Narzędzie / ewidencja</th>
                        <th>Status / pracownik</th>
                        <th>Zestaw</th>
                        <th>Operacja</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tools.map((t) => (
                        <Fragment key={t.id}>
                          <tr>
                            <td className="tool-identity">
                              {!!t.needsAttention && (
                                <span className="kit-attention" title="Urządzenie wymaga uwagi">
                                  ●{' '}
                                </span>
                              )}
                              <strong>{t.tag}</strong>
                              {displayText(t.name)}
                              <small>
                                {t.sku} · SN: {t.serialNumber || 'nie podano'}
                              </small>
                            </td>
                            <td>
                              {t.status === 'AVAILABLE'
                                ? 'Dostępne'
                                : t.status === 'ISSUED'
                                  ? 'Wydane'
                                  : t.status === 'SERVICE'
                                    ? 'W magazynie - wymaga uwagi'
                                    : t.status}
                              <small>{t.assignedTo}</small>
                            </td>
                            <td>
                              <button
                                className="secondary-button tool-fixed-button"
                                aria-expanded={expandedKit === t.id}
                                aria-controls={'tool-description-' + t.id}
                                onClick={() =>
                                  setExpandedKit((old) => (old === t.id ? null : t.id))
                                }
                              >
                                Opis przyjęcia
                              </button>
                            </td>
                            <td>
                              <div className="tool-row-actions">
                                <button
                                  className="secondary-button"
                                  onClick={() => setKitProfile(t.id)}
                                >
                                  Zestaw i historia
                                </button>
                                {t.status === 'ISSUED' && location?.canReceive && (
                                  <button
                                    className="secondary-button"
                                    onClick={() => {
                                      setToolAction({ asset: t, action: 'return' });
                                    }}
                                  >
                                    Przyjmij zwrot
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {expandedKit === t.id && (
                            <tr>
                              <td colSpan={4}>
                                <div className="tool-kit-details" id={'tool-description-' + t.id}>
                                  {kit(t)}
                                </div>
                              </td>
                            </tr>
                          )}
                          {toolAction?.asset.id === t.id && (
                            <tr className="device-return-row">
                              <td colSpan={4}>
                                <QuickToolReturn
                                  key={t.id}
                                  assetId={t.id}
                                  tag={t.tag}
                                  onClose={() => setToolAction(null)}
                                  onBusyChange={setPending}
                                  onSaved={() => {
                                    setToolAction(null);
                                    setNotice(
                                      'Przyjęto fizyczny zwrot i zapisano kontrolę zestawu.',
                                    );
                                    refresh();
                                  }}
                                />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          {tab === 'assignments' && location?.canRead && (
            <ToolAssignments key={loc} locationId={loc} />
          )}
          {tab === 'history' && (
            <section className="panel">
              <h2>Historia magazynu</h2>
              <p className="muted">
                Do 100 najnowszych ruchów materiałów i 100 operacji narzędzi w tej lokalizacji.
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Produkt / narzędzie</th>
                      <th>Operacja / ilość</th>
                      <th>Dokument</th>
                      <th>Autor / data</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...history.materials, ...history.tools].map((h, i) => (
                      <tr key={i}>
                        <td>
                          {displayText(String(h.name))}
                          <small>{String(h.sku || h.tag || '')}</small>
                        </td>
                        <td>
                          {movement[String(h.type)] || String(h.type)}
                          <small>{h.delta !== undefined ? String(h.delta) : ''}</small>
                        </td>
                        <td>{String(h.reference)}</td>
                        <td>
                          {String(h.actor)}
                          <small>
                            {new Date(
                              /(?:Z|[+-]\d{2}:\d{2})$/.test(String(h.createdAt))
                                ? String(h.createdAt)
                                : String(h.createdAt) + 'Z',
                            ).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                          </small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {tab === 'settings' && ctx.canManage && (
            <section className="panel">
              <h2>Słowniki produktów</h2>
              <p className="muted">
                Kategorie łączą produkty z kategoriami zakupów i określają dostępne cechy. Każdy
                nowy wariant korzysta z tych samych definicji.
              </p>
              <details className="inventory-config">
                <summary>Powiązanie kategorii magazynowej z zakupami</summary>
                <p className="muted">
                  Wybierz kategorię zakupów, dla której dział ma zasady zatwierdzania. Zmiana
                  dotyczy nowych zamówień; wcześniejsze zachowują swoje dane.
                </p>
                <form
                  onSubmit={(e) =>
                    void configure(
                      e,
                      'categories/' + mappingCategory + '/purchasing-category',
                      (f) => ({
                        purchasingCategoryId: Number(f.get('purchase')),
                        expectedPurchasingCategoryId: mappingExpected,
                      }),
                    )
                  }
                >
                  <fieldset disabled={pending} className="form-grid">
                    <label>
                      Kategoria magazynowa
                      <select
                        required
                        value={mappingCategory}
                        onChange={(e) => {
                          setMappingCategory(e.target.value);
                          setMappingExpected(
                            ctx.categories.find((c) => c.id === Number(e.target.value))
                              ?.purchasingCategoryId ?? null,
                          );
                        }}
                      >
                        <option value="">Wybierz kategorię</option>
                        {ctx.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {displayText(c.name)} · obecnie: {c.purchasingCategory || 'brak'}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Nowa kategoria zakupów
                      <select name="purchase" required>
                        {ctx.purchasingCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {displayText(c.name)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className="primary-button">Zapisz powiązanie</button>
                  </fieldset>
                </form>
              </details>
              <details className="inventory-config">
                <summary>Dodaj jednostkę</summary>
                <form
                  onSubmit={(e) =>
                    void configure(e, 'units', (f) => ({
                      code: f.get('code'),
                      name: f.get('name'),
                      decimalPlaces: Number(f.get('decimals')),
                    }))
                  }
                >
                  <fieldset disabled={pending} className="form-grid">
                    <label>
                      Kod
                      <input name="code" required pattern="[A-Z][A-Z0-9_]{0,19}" />
                    </label>
                    <label>
                      Nazwa
                      <input name="name" required maxLength={80} />
                    </label>
                    <label>
                      Miejsca dziesiętne
                      <input
                        name="decimals"
                        type="number"
                        min={0}
                        max={6}
                        defaultValue={0}
                        required
                      />
                    </label>
                    <button className="primary-button">Dodaj jednostkę</button>
                  </fieldset>
                </form>
              </details>
              <details className="inventory-config">
                <summary>Dodaj definicję cechy</summary>
                <form
                  onSubmit={(e) =>
                    void configure(e, 'definitions', (f) => ({
                      code: f.get('code'),
                      name: f.get('name'),
                      valueType: f.get('type'),
                    }))
                  }
                >
                  <fieldset disabled={pending} className="form-grid">
                    <label>
                      Kod
                      <input name="code" required pattern="[A-Z][A-Z0-9_]{0,59}" />
                    </label>
                    <label>
                      Nazwa
                      <input name="name" required maxLength={120} />
                    </label>
                    <label>
                      Typ
                      <select name="type">
                        <option value="TEXT">Tekst</option>
                        <option value="NUMBER">Liczba</option>
                        <option value="BOOLEAN">Tak / Nie</option>
                      </select>
                    </label>
                    <button className="primary-button">Dodaj cechę</button>
                  </fieldset>
                </form>
              </details>
              <details className="inventory-config">
                <summary>Dodaj kategorię produktów</summary>
                <form
                  onSubmit={(e) =>
                    void configure(e, 'categories', (f) => ({
                      code: f.get('code'),
                      name: f.get('name'),
                      purchasingCategoryId: Number(f.get('purchase')),
                      attributeIds: ctx.definitions
                        .filter((d) => f.has('attr-' + d.id))
                        .map((d) => d.id),
                    }))
                  }
                >
                  <fieldset disabled={pending}>
                    <div className="form-grid">
                      <label>
                        Kod
                        <input name="code" required pattern="[A-Z][A-Z0-9_]{0,59}" />
                      </label>
                      <label>
                        Nazwa
                        <input name="name" required maxLength={120} />
                      </label>
                      <label>
                        Kategoria zakupów
                        <select name="purchase" required>
                          {ctx.purchasingCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {displayText(c.name)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <h3>Cechy dostępne w kategorii</h3>
                    <div className="inventory-definition-list">
                      {ctx.definitions.map((d) => (
                        <label className="checkbox-label" key={d.id}>
                          <input type="checkbox" name={'attr-' + d.id} />
                          {displayText(d.name)}
                        </label>
                      ))}
                    </div>
                    <button className="primary-button">Dodaj kategorię</button>
                  </fieldset>
                </form>
              </details>
            </section>
          )}
        </>
      )}
    </>
  );
}
