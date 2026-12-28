import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { mutate } from '@/lib/api';
export interface Warehouse {
  id: number;
  code: string;
  name: string;
  departmentId: number;
  department: string;
  sectorCount: number;
  canManage: boolean;
}
export interface Sector {
  id: number;
  warehouseId: number;
  code: string;
  name: string;
}
/**
 * Buduję widok hal i sektorów magazynowych i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola warehouses, sectors, departments, selectedWarehouse, operationalLocations, onChanged, onSelect, onBusyChange.
 * @returns elementy React składające się na opisany widok
 */
export function WarehouseStructure({
  warehouses,
  sectors,
  departments,
  selectedWarehouse,
  operationalLocations,
  onChanged,
  onSelect,
  onBusyChange,
}: {
  warehouses: Warehouse[];
  sectors: Sector[];
  departments: { id: number; name: string }[];
  selectedWarehouse: string;
  operationalLocations: number[];
  onChanged: (warehouseId?: number, locationId?: number) => void;
  onSelect: (warehouseId: number, locationId: number) => void;
  onBusyChange: (value: boolean) => void;
}) {
  const [mode, setMode] = useState<'warehouse' | 'sector' | null>(null),
    [department, setDepartment] = useState(
      String(departments.find((d) => d.name === 'Magazyn')?.id || departments[0]?.id || ''),
    ),
    [warehouse, setWarehouse] = useState(
      selectedWarehouse || String(warehouses.find((w) => w.canManage)?.id || ''),
    ),
    [code, setCode] = useState(''),
    [name, setName] = useState(''),
    [initial, setInitial] = useState([{ code: 'GENERAL', name: 'Strefa ogólna' }]),
    [editing, setEditing] = useState<{
      kind: 'warehouse' | 'sector';
      id: number;
      code: string;
      name: string;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (mode || editing) {
      form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.current?.querySelector<HTMLElement>('input,select')?.focus({ preventScroll: true });
    }
  }, [mode, editing]);
  const manageable = warehouses.filter((w) => w.canManage);
  /**
   * Rozpoczynam edycję hal i sektorów magazynowych.
   * @param kind rodzaj operacji lub zasobu
   * @param warehouseId identyfikator hali magazynowej
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function begin(kind: 'warehouse' | 'sector', warehouseId?: number) {
    setMode(kind);
    setEditing(null);
    setCode('');
    setName('');
    setError('');
    setNotice('');
    if (warehouseId) {
      setWarehouse(String(warehouseId));
    }
    setInitial([{ code: 'GENERAL', name: 'Strefa ogólna' }]);
  }
  /**
   * Aktualizuję dane hal i sektorów magazynowych.
   * @param kind rodzaj operacji lub zasobu
   * @param place hala albo sektor magazynu
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function edit(kind: 'warehouse' | 'sector', place: { id: number; code: string; name: string }) {
    setEditing({ kind, ...place });
    setMode(null);
    setCode(place.code);
    setName(place.name);
    setError('');
    setNotice('');
  }
  /**
   * Zapisuję zmiany hal i sektorów magazynowych.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      if (editing) {
        await mutate(
          '/inventory/' +
            (editing.kind === 'warehouse' ? 'warehouses/' : 'locations/') +
            editing.id,
          { code, name, expectedCode: editing.code, expectedName: editing.name },
        );
        setNotice(
          'Zmieniono oznaczenie. Stany i dokumenty pozostają przypisane do tego samego miejsca.',
        );
        onChanged();
      } else if (mode === 'warehouse') {
        const result = await mutate<{ id: number; locationIds: number[] }>(
          '/inventory/warehouses',
          { departmentId: Number(department), code, name, sectors: initial },
        );
        setNotice(
          'Utworzono halę wraz z sektorami. Możesz już wskazać miejsce przyjęcia lub wydania.',
        );
        onChanged(result.id, result.locationIds[0]);
      } else {
        const result = await mutate<{ id: number }>('/inventory/locations', {
          warehouseId: Number(warehouse),
          code,
          name,
        });
        setNotice('Dodano sektor do wybranej hali.');
        onChanged(Number(warehouse), result.id);
      }
      setMode(null);
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać struktury magazynu.');
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  return (
    <section className="panel warehouse-structure">
      <div className="section-heading">
        <div>
          <p className="eyebrow">ORGANIZACJA PRZESTRZENI</p>
          <h2>Hale i sektory</h2>
        </div>
        <button
          className="primary-button"
          disabled={busy || !departments.length}
          onClick={() => begin('warehouse')}
        >
          + Dodaj halę / magazyn
        </button>
      </div>
      <p className="muted">
        Hala lub magazyn to osobny obiekt. Sektory to wydzielone części tego obiektu, np. Hala A →
        sektor A, B i C. Każdy sektor ma własny stan i dokumenty operacji.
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
      {(mode || editing) && (
        <form ref={form} onSubmit={save} className="warehouse-structure-form">
          <h3>
            {editing
              ? 'Zmień oznaczenie ' + (editing.kind === 'warehouse' ? 'hali' : 'sektora')
              : mode === 'warehouse'
                ? 'Nowa hala / magazyn'
                : 'Nowy sektor w istniejącej hali'}
          </h3>
          <fieldset disabled={busy}>
            <div className="form-grid">
              {!editing && mode === 'warehouse' && (
                <label>
                  Dział odpowiedzialny *
                  <select
                    required
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {displayText(d.name)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!editing && mode === 'sector' && (
                <label>
                  Hala / magazyn dla sektora *
                  <select required value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
                    {manageable.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {displayText(w.name)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Oznaczenie{' '}
                {editing?.kind === 'warehouse' || mode === 'warehouse' ? 'hali' : 'sektora'} *
                <input
                  required
                  pattern={
                    editing?.kind === 'warehouse' || mode === 'warehouse'
                      ? '[A-Z0-9_-]{1,40}'
                      : '[A-Z0-9_-]{1,60}'
                  }
                  maxLength={editing?.kind === 'warehouse' || mode === 'warehouse' ? 40 : 60}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder={displayText(
                    editing?.kind === 'warehouse' || mode === 'warehouse' ? 'HALA-A' : 'SEKTOR-B',
                  )}
                />
                <small>Wielkie litery, cyfry, myślnik lub podkreślenie.</small>
              </label>
              <label>
                Nazwa *
                <input
                  required
                  maxLength={160}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={displayText(
                    editing?.kind === 'warehouse' || mode === 'warehouse'
                      ? 'Hala produkcyjna A'
                      : 'Sektor B - materiały budowlane',
                  )}
                />
              </label>
            </div>
            {!editing && mode === 'warehouse' && (
              <>
                <div className="section-heading">
                  <h4>Sektory w nowej hali</h4>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      setInitial([
                        { code: 'A', name: 'Sektor A' },
                        { code: 'B', name: 'Sektor B' },
                        { code: 'C', name: 'Sektor C' },
                      ])
                    }
                  >
                    Przygotuj 3 sektory: A, B, C
                  </button>
                </div>
                {initial.map((s, i) => (
                  <div className="warehouse-sector-input" key={i}>
                    <label>
                      Oznaczenie sektora {i + 1}
                      <input
                        required
                        pattern="[A-Z0-9_-]{1,60}"
                        maxLength={60}
                        value={s.code}
                        onChange={(e) =>
                          setInitial((old) =>
                            old.map((x, j) =>
                              j === i ? { ...x, code: e.target.value.toUpperCase() } : x,
                            ),
                          )
                        }
                      />
                    </label>
                    <label>
                      Nazwa sektora {i + 1}
                      <input
                        required
                        maxLength={160}
                        value={s.name}
                        onChange={(e) =>
                          setInitial((old) =>
                            old.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                          )
                        }
                      />
                    </label>
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={initial.length === 1}
                      onClick={() => setInitial((old) => old.filter((_, j) => j !== i))}
                    >
                      Usuń sektor {i + 1}
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="secondary-button"
                  disabled={initial.length >= 50}
                  onClick={() => setInitial((old) => [...old, { code: '', name: '' }])}
                >
                  + Kolejny sektor
                </button>
              </>
            )}
            <p className="muted">
              {editing
                ? 'Zmiana nazwy lub oznaczenia zachowuje dotychczasowe stany i historię.'
                : 'Nowy sektor zaczyna z pustym stanem. Dodanie go nie przenosi towaru z istniejących stref.'}
            </p>
            <div className="actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setMode(null);
                  setEditing(null);
                }}
              >
                Anuluj
              </button>
              <button className="primary-button">
                {busy
                  ? 'Zapisywanie…'
                  : editing
                    ? 'Zapisz oznaczenie'
                    : mode === 'warehouse'
                      ? 'Utwórz halę i sektory'
                      : 'Dodaj sektor'}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <div className="warehouse-hall-grid">
        {manageable.map((w) => (
          <article key={w.id} className="warehouse-hall-card">
            <div className="section-heading">
              <div>
                <span className="warehouse-place-code">{w.code}</span>
                <h3>{displayText(w.name)}</h3>
                <p className="muted">
                  Dział: {displayText(w.department)} · Sektory: {w.sectorCount}
                </p>
              </div>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => edit('warehouse', w)}
              >
                Zmień oznaczenie hali
              </button>
            </div>
            {sectors.filter((s) => s.warehouseId === w.id).length === 0 ? (
              <p className="empty-state">
                Ta hala nie ma jeszcze sektora. Dodaj pierwszy, aby rejestrować w niej towar.
              </p>
            ) : (
              <ul className="warehouse-sector-list">
                {sectors
                  .filter((s) => s.warehouseId === w.id)
                  .map((s) => (
                    <li key={s.id}>
                      <div>
                        <strong>{s.code}</strong>
                        <span>{displayText(s.name)}</span>
                      </div>
                      <div className="warehouse-sector-actions">
                        {operationalLocations.includes(s.id) && (
                          <button
                            className="secondary-button"
                            disabled={busy}
                            onClick={() => onSelect(w.id, s.id)}
                          >
                            Otwórz sektor
                          </button>
                        )}
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => edit('sector', s)}
                        >
                          Zmień oznaczenie sektora
                        </button>
                      </div>
                    </li>
                  ))}
              </ul>
            )}
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => begin('sector', w.id)}
            >
              + Dodaj sektor do tej hali
            </button>
          </article>
        ))}
      </div>
      {manageable.length === 0 && (
        <p className="empty-state">
          Brak hal, którymi możesz zarządzać. Osoba z prawem zarządzania magazynem może dodać
          pierwszy obiekt.
        </p>
      )}
    </section>
  );
}
