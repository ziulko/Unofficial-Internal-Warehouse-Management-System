import { displayText } from '@/lib/displayText';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { MaterialReturns } from './MaterialReturns';
import { QuickToolReturn } from './DeviceChecklist';
interface Doc {
  id: number;
  number: string;
  reference: string;
  recipient: string | null;
  materials: number;
}
interface Tool {
  id: number;
  tag: string;
  name: string;
  serialNumber: string | null;
  status: string;
}
/**
 * Buduję widok zwrotów z budowy i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola locationId, onSaved, onBusyChange.
 * @returns elementy React składające się na opisany widok
 */
export function SiteReturns({
  locationId,
  onSaved,
  onBusyChange,
}: {
  locationId: string;
  onSaved: () => void;
  onBusyChange: (v: boolean) => void;
}) {
  const [documents, setDocuments] = useState<Doc[]>([]),
    [tools, setTools] = useState<Tool[]>([]),
    [selected, setSelected] = useState(''),
    [tool, setTool] = useState<number | null>(null),
    [search, setSearch] = useState(''),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      api<Doc[]>('/inventory/issue-documents?locationId=' + locationId),
      api<Tool[]>('/inventory/assets?locationId=' + locationId + '&status=ISSUED'),
    ])
      .then(([d, t]) => {
        if (active) {
          setDocuments(d.filter((d) => d.materials > 0));
          setTools(t);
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
  /**
   * Aktualizuję informację o trwającej operacji w formularzu.
   * @param v przetwarzana wartość
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  const changeBusy = (v: boolean) => {
    setBusy(v);
    onBusyChange(v);
  };
  return (
    <section className="panel site-returns">
      <h2>Zwrot z budowy / nadwyżka po wydaniu</h2>
      <p className="warning-banner">
        To zwrot do magazynu, nie dostawa od dostawcy. Nie rozlicza zamówień. Materiały wrócą do
        sektora pierwotnego wydania.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {displayText(error)}
        </p>
      )}
      <h3>Materiały do zwrotu</h3>
      <label className="inventory-search">
        Wydanie źródłowe materiałów
        <select disabled={busy} value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Wybierz dokument WYD z tego sektora</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.number} · {d.reference} · {d.recipient || 'Bez wskazanego odbiorcy'}
            </option>
          ))}
        </select>
      </label>
      {!documents.length && (
        <p className="muted">Brak zbiorowych wydań materiałów w tym sektorze.</p>
      )}
      {selected && (
        <MaterialReturns
          key={selected}
          documentId={Number(selected)}
          onSaved={() => {
            onSaved();
            setRevision((r) => r + 1);
          }}
          onBusyChange={changeBusy}
        />
      )}
      <h3>Narzędzia do zwrotu</h3>
      <label className="inventory-search">
        Szukaj wydanego urządzenia
        <input
          type="search"
          value={search}
          disabled={busy}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Numer ewidencyjny, SN lub nazwa"
        />
      </label>
      {tools
        .filter((t) =>
          (t.tag + ' ' + t.name + ' ' + t.serialNumber)
            .toLocaleLowerCase('pl')
            .includes(search.toLocaleLowerCase('pl')),
        )
        .map((t) => (
          <div className="site-return-tool" key={t.id}>
            <div className="section-heading">
              <span>
                <strong>{t.tag}</strong> · {displayText(t.name)}
                <small>SN: {t.serialNumber || 'nie podano'}</small>
              </span>
              <button className="secondary-button" disabled={busy} onClick={() => setTool(t.id)}>
                Sprawdź i przyjmij urządzenie
              </button>
            </div>
            {tool === t.id && (
              <QuickToolReturn
                assetId={t.id}
                tag={t.tag}
                onClose={() => setTool(null)}
                onBusyChange={changeBusy}
                onSaved={() => {
                  setTool(null);
                  setRevision((r) => r + 1);
                  onSaved();
                }}
              />
            )}
          </div>
        ))}
      {tools.length === 0 && <p className="muted">Brak wydanych urządzeń z tego sektora.</p>}
    </section>
  );
}
