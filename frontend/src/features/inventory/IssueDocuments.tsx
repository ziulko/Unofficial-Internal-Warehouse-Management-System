import { matchesSearch } from '@/lib/search';
import { displayText } from '@/lib/displayText';
import { IssueKitChecklist, type IssueKitSelection } from './DeviceChecklist';
import { MaterialReturns } from './MaterialReturns';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Material {
  id: number;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  baseUnitId: number;
  tracking: string;
  returnable: boolean;
}
interface Tool {
  id: number;
  tag: string;
  sku: string;
  name: string;
  serialNumber: string | null;
  status: string;
  version: string;
}
interface Document {
  id: number;
  number: string;
  reference: string;
  createdAt: string;
  actor: string;
  recipient: string | null;
  materials: number;
  tools: number;
}
interface Detail {
  materials: { productId: number; sku: string; name: string; quantity: number; unit: string }[];
  tools: {
    assetId: number;
    tag: string;
    sku: string;
    name: string;
    kitJson: string;
    kitComment: string | null;
  }[];
}
type Line = { product: Material; quantity: string };
/**
 * Buduję widok dokumentów wydań i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola locationId, creating, canIssue, units, onCreatingChange, onBusyChange, onSaved, revision.
 * @returns elementy React składające się na opisany widok
 */
export function IssueDocuments({
  locationId,
  creating,
  canIssue,
  units,
  onCreatingChange,
  onBusyChange,
  onSaved,
  revision,
}: {
  locationId: string;
  creating: boolean;
  canIssue: boolean;
  units: { id: number; decimalPlaces: number }[];
  onCreatingChange: (value: boolean) => void;
  onBusyChange: (value: boolean) => void;
  onSaved: () => void;
  revision: number;
}) {
  const [materials, setMaterials] = useState<Material[]>([]),
    [tools, setTools] = useState<Tool[]>([]),
    [people, setPeople] = useState<{ id: number; name: string }[]>([]),
    [lines, setLines] = useState<Line[]>([]),
    [selectedTools, setSelectedTools] = useState<Tool[]>([]),
    [recipient, setRecipient] = useState(''),
    [reference, setReference] = useState(''),
    [materialSearch, setMaterialSearch] = useState(''),
    [toolSearch, setToolSearch] = useState(''),
    [product, setProduct] = useState(''),
    [documents, setDocuments] = useState<Document[]>([]),
    [selectedDocument, setSelectedDocument] = useState<number | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [kitSelections, setKitSelections] = useState<Record<number, IssueKitSelection | null>>({});
  const nonce = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    api<Document[]>('/inventory/issue-documents?locationId=' + locationId)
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
    if (!creating || !canIssue) {
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api<Material[]>('/inventory/stock?locationId=' + locationId + '&kind=MATERIAL'),
      api<Tool[]>('/inventory/assets?locationId=' + locationId),
      api<typeof people>('/inventory/people?locationId=' + locationId),
    ])
      .then(([m, t, p]) => {
        if (active) {
          setMaterials(m);
          setTools(t);
          setPeople(p);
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
  }, [creating, canIssue, locationId, refresh]);
  useEffect(() => {
    if (creating) {
      setKitSelections({});
      setLines([]);
      setSelectedTools([]);
      setRecipient('');
      setReference('');
      setMaterialSearch('');
      setToolSearch('');
      setProduct('');
      setSelectedDocument(null);
      setDetail(null);
      setError('');
      setNotice('');
      nonce.current = null;
    }
  }, [creating]);
  useEffect(() => {
    nonce.current = null;
  }, [lines, selectedTools, recipient, reference, locationId, kitSelections]);
  useEffect(() => {
    let active = true;
    setDetail(null);
    if (selectedDocument !== null) {
      api<Detail>('/inventory/issue-documents/' + selectedDocument)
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
  }, [selectedDocument]);
  /**
   * Obsługuję zatwierdzenie formularza dokumentów wydań.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!lines.length && !selectedTools.length) {
      setError('Dodaj przynajmniej jeden materiał lub narzędzie.');
      return;
    }
    setBusy(true);
    onBusyChange(true);
    setError('');
    nonce.current ??= crypto.randomUUID();
    try {
      const result = await mutate<{ id: number; number: string }>('/inventory/issue-documents', {
        requestId: nonce.current,
        locationId: Number(locationId),
        employeeId: recipient ? Number(recipient) : null,
        reference,
        materials: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
        assets: selectedTools.map((t) => ({
          assetId: t.id,
          expectedVersion: kitSelections[t.id]?.version,
          kitChecks: kitSelections[t.id]?.checks,
          comment: kitSelections[t.id]?.comment || null,
        })),
      });
      onCreatingChange(false);
      setSelectedDocument(result.id);
      setNotice(
        'Zapisano ' +
          result.number +
          '. Wydano wszystkie materiały i narzędzia; operacje są w historii magazynu.',
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać wydania.');
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  const requiresRecipient = selectedTools.length > 0 || lines.some((l) => l.product.returnable);
  const candidates = materials.filter(
      (m) =>
        m.quantity > 0 &&
        !lines.some((l) => l.product.id === m.id) &&
        matchesSearch(materialSearch, m.name + ' ' + m.sku + ' ' + m.unit),
    ),
    availableTools = tools.filter(
      (t) =>
        t.status === 'AVAILABLE' &&
        matchesSearch(
          toolSearch,
          t.name + ' ' + t.sku + ' ' + t.tag + ' ' + (t.serialNumber || ''),
        ),
    ),
    document = documents.find((d) => d.id === selectedDocument);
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
      {creating && canIssue && (
        <section className="panel">
          <h2>Nowe wydanie materiałów i narzędzi</h2>
          <p className="muted">
            Zbierz wszystkie pozycje w jednym dokumencie. Stan zmieni się dopiero po potwierdzeniu
            całego wydania. Jeśli choć jednej pozycji nie da się wydać, żadna nie zostanie zapisana.
          </p>
          <form onSubmit={submit}>
            <fieldset disabled={busy || loading}>
              <div className="form-grid">
                <label>
                  Odbiorca - pracownik{requiresRecipient ? ' *' : ' (opcjonalnie dla zużywalnych)'}
                  <select
                    required={requiresRecipient}
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                  >
                    <option value="">Wybierz pracownika</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {displayText(p.name)} · ID {p.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Dokument / projekt / cel wydania *
                  <input
                    required
                    maxLength={80}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Np. remont biura / brygada A"
                  />
                </label>
              </div>
              <div className="section-heading">
                <h3>Materiały · {lines.length}/50</h3>
              </div>
              <div className="form-grid">
                <label>
                  Szukaj materiału
                  <input
                    type="search"
                    value={materialSearch}
                    onChange={(e) => {
                      setMaterialSearch(e.target.value);
                      setProduct('');
                    }}
                    placeholder="Nazwa lub SKU"
                  />
                </label>
                <label>
                  Dodaj materiał
                  <select value={product} onChange={(e) => setProduct(e.target.value)}>
                    <option value="">Wybierz materiał z dostępnym stanem</option>
                    {candidates.slice(0, 50).map((m) => (
                      <option key={m.id} value={m.id}>
                        {displayText(m.name)} · {m.sku} · dostępne {m.quantity} {m.unit}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                className="secondary-button"
                disabled={!product || lines.length >= 50}
                onClick={() => {
                  const m = materials.find((m) => m.id === Number(product));
                  if (m && !lines.some((l) => l.product.id === m.id)) {
                    setLines((old) =>
                      old.some((l) => l.product.id === m.id)
                        ? old
                        : [...old, { product: m, quantity: '1' }],
                    );
                    setProduct('');
                  }
                }}
              >
                + Dodaj materiał do wydania
              </button>
              {candidates.length > 50 && (
                <p className="muted">Pokazano pierwsze 50 materiałów. Doprecyzuj wyszukiwanie.</p>
              )}
              {lines.length > 0 && (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Materiał</th>
                        <th>Dostępne</th>
                        <th>Ilość do wydania</th>
                        <th>Usuń</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => {
                        const current = materials.find((m) => m.id === l.product.id),
                          places =
                            units.find((u) => u.id === l.product.baseUnitId)?.decimalPlaces ?? 6;
                        return (
                          <tr key={l.product.id}>
                            <td>
                              {displayText(l.product.name)}
                              <small>{l.product.sku}</small>
                            </td>
                            <td>
                              {current?.quantity ?? 0} {l.product.unit}
                            </td>
                            <td>
                              <label className="batch-quantity-label">
                                Ilość: {l.product.sku}
                                <input
                                  aria-label={displayText('Ilość ' + l.product.sku)}
                                  type="number"
                                  required
                                  min={10 ** -places}
                                  step={10 ** -places}
                                  max={current?.quantity ?? 0}
                                  value={l.quantity}
                                  onChange={(e) =>
                                    setLines((old) =>
                                      old.map((x) =>
                                        x.product.id === l.product.id
                                          ? { ...x, quantity: e.target.value }
                                          : x,
                                      ),
                                    )
                                  }
                                />
                              </label>
                            </td>
                            <td>
                              <button
                                className="secondary-button"
                                type="button"
                                onClick={() =>
                                  setLines((old) =>
                                    old.filter((x) => x.product.id !== l.product.id),
                                  )
                                }
                              >
                                Usuń materiał
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="section-heading">
                <h3>Narzędzia · {selectedTools.length}/50</h3>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setRefresh((v) => v + 1)}
                >
                  Odśwież dostępność
                </button>
              </div>
              <label className="inventory-search">
                Szukaj egzemplarza narzędzia
                <input
                  type="search"
                  value={toolSearch}
                  onChange={(e) => setToolSearch(e.target.value)}
                  placeholder="Nazwa, SKU, numer ewidencyjny lub SN"
                />
              </label>
              <p className="muted">
                Zaznacz konkretne egzemplarze. Wszystkie narzędzia zostaną przypisane wskazanemu
                odbiorcy.
              </p>
              {loading ? (
                <p role="status">Ładowanie dostępności…</p>
              ) : availableTools.length === 0 ? (
                <p className="empty-state">Brak dostępnych narzędzi spełniających kryteria.</p>
              ) : (
                <div className="batch-tool-list">
                  {availableTools.slice(0, 50).map((t) => (
                    <label key={t.id} className="batch-tool-choice">
                      <input
                        type="checkbox"
                        checked={selectedTools.some((a) => a.id === t.id)}
                        disabled={
                          selectedTools.length >= 50 && !selectedTools.some((a) => a.id === t.id)
                        }
                        onChange={(e) =>
                          setSelectedTools((old) =>
                            e.target.checked ? [...old, t] : old.filter((a) => a.id !== t.id),
                          )
                        }
                      />
                      <span>
                        <strong>{t.tag}</strong>
                        <span>{displayText(t.name)}</span>
                        <small>
                          {t.sku} · SN: {t.serialNumber || 'nie podano'}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {availableTools.length > 50 && (
                <p className="muted">
                  Pokazano pierwsze 50 egzemplarzy. Wyszukaj pozostałe po nazwie lub numerze.
                </p>
              )}
              {selectedTools.length > 0 && (
                <section className="issue-tool-reviews">
                  <h4>Wybrane egzemplarze - kontrola wydania</h4>
                  {selectedTools.map((t) => (
                    <section className="issue-tool-review" key={t.id}>
                      <div className="section-heading">
                        <strong>
                          {t.tag} · {displayText(t.name)}
                        </strong>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setSelectedTools((old) => old.filter((a) => a.id !== t.id));
                            setKitSelections((old) => ({ ...old, [t.id]: null }));
                          }}
                        >
                          Usuń narzędzie
                        </button>
                      </div>
                      <IssueKitChecklist
                        assetId={t.id}
                        onChange={(value) => setKitSelections((old) => ({ ...old, [t.id]: value }))}
                      />
                    </section>
                  ))}
                </section>
              )}
              <p className="batch-summary">
                Pozycje materiałowe: {lines.length} · Egzemplarze narzędzi: {selectedTools.length}
              </p>
              <div className="actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => onCreatingChange(false)}
                >
                  Anuluj wydanie
                </button>
                <button
                  className="primary-button"
                  disabled={
                    busy ||
                    loading ||
                    (!lines.length && !selectedTools.length) ||
                    selectedTools.some(
                      (t) =>
                        !kitSelections[t.id]?.checks.some(
                          (c) => c.name === 'Urządzenie - obecne i sprawne' && c.goodQuantity === 1,
                        ),
                    )
                  }
                >
                  {busy ? 'Zapisywanie…' : 'Potwierdź całe wydanie'}
                </button>
              </div>
            </fieldset>
          </form>
        </section>
      )}
      {!creating && (
        <>
          <section className="panel">
            <h2>Dokumenty wydań</h2>
            <p className="muted">
              Do 100 najnowszych dokumentów z wybranej lokalizacji. Jeden dokument może zawierać
              wiele materiałów i narzędzi.
            </p>
            {documents.length === 0 ? (
              <p className="empty-state">
                Brak wydań zbiorowych. Użyj przycisku „Nowe wydanie”. Wcześniejsze pojedyncze
                operacje pozostają w historii ruchów.
              </p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Numer / cel</th>
                      <th>Pozycje</th>
                      <th>Odbiorca</th>
                      <th>Wydający / data</th>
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
                        <td>
                          Materiały: {d.materials} · Narzędzia: {d.tools}
                        </td>
                        <td>{d.recipient || 'Nie wskazano'}</td>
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
                            disabled={busy}
                            onClick={() => {
                              setSelectedDocument(d.id);
                              setError('');
                            }}
                          >
                            Szczegóły wydania
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {selectedDocument !== null && (
            <section className="panel">
              <div className="section-heading">
                <h2>{document?.number || 'WYD-' + selectedDocument}</h2>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => setSelectedDocument(null)}
                >
                  Zamknij szczegóły
                </button>
              </div>
              {document && (
                <p className="muted">
                  {document.reference} · odbiorca: {document.recipient || 'nie wskazano'} · wydał:{' '}
                  {document.actor}
                </p>
              )}
              {!detail ? (
                <p>Ładowanie pozycji…</p>
              ) : (
                <>
                  <h3>Materiały</h3>
                  {detail.materials.length === 0 ? (
                    <p className="muted">Brak materiałów.</p>
                  ) : (
                    <ul>
                      {detail.materials.map((m) => (
                        <li key={m.productId}>
                          {displayText(m.name)} · {m.sku} · {m.quantity} {m.unit}
                        </li>
                      ))}
                    </ul>
                  )}
                  <MaterialReturns
                    key={selectedDocument}
                    documentId={selectedDocument}
                    onSaved={onSaved}
                    onBusyChange={(value) => {
                      setBusy(value);
                      onBusyChange(value);
                    }}
                  />
                  <h3>Narzędzia</h3>
                  {detail.tools.length === 0 ? (
                    <p className="muted">Brak narzędzi.</p>
                  ) : (
                    <ul>
                      {detail.tools.map((t) => (
                        <li key={t.assetId}>
                          {t.tag} · {displayText(t.name)} · {t.sku}
                          <IssuedKit value={t.kitJson} />
                          {t.kitComment && <p className="muted">{t.kitComment}</p>}
                        </li>
                      ))}
                    </ul>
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

/**
 * Pokazuję elementy wyposażenia zapisane przy wydaniu narzędzia.
 * Dane wejściowe: pola value.
 * @returns elementy React składające się na opisany widok
 */
function IssuedKit({ value }: { value: string }) {
  try {
    const rows = JSON.parse(value || '[]') as { name: string; quantity: number }[];
    return rows.length ? (
      <ul className="issued-kit-list">
        {rows.map((r, i) => (
          <li key={i}>
            {displayText(r.name)}: <strong>{r.quantity}</strong>
            {r.quantity === 0 ? ' - nie wydano' : ''}
          </li>
        ))}
      </ul>
    ) : (
      <p className="muted">Starsze wydanie bez listy zestawu.</p>
    );
  } catch {
    return null;
  }
}
