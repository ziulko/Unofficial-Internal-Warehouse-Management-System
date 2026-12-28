import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState } from 'react';
import { api, mutate } from '@/lib/api';
import { Icon } from '@/components/ui/Icon';
import { type Tile, type Layout, type Id, labels, icons, defaults } from './dashboardLayout';
/**
 * Buduję widok kafelków pulpitu i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function DashboardPreferences() {
  const [layout, setLayout] = useState<Layout | null>(null),
    [saved, setSaved] = useState<Layout | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const dragging = useRef<Id | null>(null);
  /**
   * Wczytuję dane kafelków pulpitu.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function load() {
    setPending(true);
    setError('');
    try {
      const d = await api<Layout>('/dashboard/layout');
      setLayout(d);
      setSaved(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się wczytać pulpitu.');
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    let active = true;
    api<Layout>('/dashboard/layout')
      .then((d) => {
        if (active) {
          setLayout(d);
          setSaved(d);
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
  /**
   * Aktualizuję stan kafelków pulpitu.
   * @param id identyfikator zasobu objętego operacją kafelków pulpitu
   * @param change opis zmiany
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function update(id: Id, change: Partial<Tile>) {
    setLayout((old) =>
      old ? { ...old, tiles: old.tiles.map((t) => (t.id === id ? { ...t, ...change } : t)) } : old,
    );
    setNotice('');
  }
  /**
   * Zmieniam kolejność kafelków w edytowanym układzie.
   * @param id identyfikator zasobu objętego operacją kafelków pulpitu
   * @param target miejsce docelowe lub wskazany zasób
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function move(id: Id, target: number) {
    setLayout((old) => {
      if (!old) {
        return old;
      }
      const tiles = [...old.tiles],
        from = tiles.findIndex((t) => t.id === id);
      if (target < 0 || target >= tiles.length) {
        return old;
      }
      const [tile] = tiles.splice(from, 1);
      tiles.splice(target, 0, tile);
      return { ...old, tiles };
    });
  }
  /**
   * Zapisuję zmiany kafelków pulpitu.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function save() {
    if (!layout) {
      return;
    }
    setPending(true);
    setError('');
    try {
      const d = await mutate<Layout>('/dashboard/layout', {
        tiles: layout.tiles,
        expectedVersion: layout.version ?? null,
      });
      setLayout(d);
      setSaved(d);
      setNotice('Układ pulpitu został zapisany na Twoim koncie.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać układu.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="dashboard-preferences">
      <div className="profile-section-heading">
        <span className="section-kicker">TWOJA PRZESTRZEŃ</span>
        <h2>Wygląd pulpitu</h2>
        <p>
          Wybierz informacje, które chcesz mieć pod ręką. Układ jest przypisany do Twojego konta.
        </p>
      </div>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}{' '}
          <button className="secondary-button" disabled={pending} onClick={() => void load()}>
            Wczytaj zapisany układ
          </button>
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {displayText(notice)}
        </p>
      )}
      {!layout ? (
        <p role="status">
          {displayText(error ? 'Nie udało się wczytać układu.' : 'Ładowanie ustawień…')}
        </p>
      ) : (
        <>
          <div className="preferences-toolbar">
            <div>
              <strong>{layout.tiles.filter((t) => t.visible).length} z 4 kafelków włączone</strong>
              <p>Kolejność zmienisz strzałkami lub przeciągając kartę za nagłówek.</p>
            </div>
            <button
              className="secondary-button"
              disabled={pending}
              onClick={() => {
                setLayout((old) =>
                  old ? { ...old, tiles: defaults.map((t) => ({ ...t })) } : old,
                );
                setNotice('');
              }}
            >
              Przywróć domyślny układ
            </button>
          </div>
          <div className="preferences-tiles">
            {layout.tiles.map((t, index) => (
              <article
                key={t.id}
                className={'preference-tile' + (!t.visible ? ' is-hidden' : '')}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!pending && dragging.current) {
                    move(dragging.current, index);
                    dragging.current = null;
                    setNotice('');
                  }
                }}
              >
                <header
                  draggable={!pending}
                  onDragStart={(e) => {
                    dragging.current = t.id;
                    e.dataTransfer.setData('text/plain', t.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    dragging.current = null;
                  }}
                >
                  <span className="preference-order">0{index + 1}</span>
                  <span className="tile-icon">
                    <Icon name={icons[t.id]} />
                  </span>
                  <div>
                    <h3>{labels[t.id]}</h3>
                    <p>{descriptions[t.id]}</p>
                  </div>
                  <span className="drag-grip" aria-hidden="true">
                    ⠿
                  </span>
                </header>
                <div className="preference-options">
                  <label className="preference-visibility">
                    <input
                      type="checkbox"
                      checked={t.visible}
                      disabled={pending}
                      onChange={(e) => update(t.id, { visible: e.target.checked })}
                    />
                    <span>Widoczny na pulpicie</span>
                  </label>
                  <label className="preference-width">
                    Szerokość
                    <select
                      disabled={pending}
                      value={t.width}
                      onChange={(e) => update(t.id, { width: Number(e.target.value) })}
                    >
                      <option value={1}>Jedna kolumna</option>
                      <option value={2}>Pełna szerokość</option>
                    </select>
                  </label>
                  <div className="preference-move">
                    <button
                      className="secondary-button"
                      disabled={pending || index === 0}
                      aria-label={displayText('Przesuń wcześniej ' + labels[t.id])}
                      onClick={() => {
                        move(t.id, index - 1);
                        setNotice('');
                      }}
                    >
                      ↑
                    </button>
                    <button
                      className="secondary-button"
                      disabled={pending || index === layout.tiles.length - 1}
                      aria-label={displayText('Przesuń później ' + labels[t.id])}
                      onClick={() => {
                        move(t.id, index + 1);
                        setNotice('');
                      }}
                    >
                      ↓
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="preferences-preview">
            <span className="section-kicker">SCHEMAT UKŁADU</span>
            <div className="preferences-mini-grid">
              {layout.tiles
                .filter((t) => t.visible)
                .map((t) => (
                  <div key={t.id} className={t.width === 2 ? 'wide' : ''}>
                    <Icon name={icons[t.id]} />
                    {labels[t.id]}
                  </div>
                ))}
              {!layout.tiles.some((t) => t.visible) && (
                <p>Włącz kafelek, aby pojawił się na pulpicie.</p>
              )}
            </div>
          </div>
          <div className="preferences-save">
            <p>Zmiany zaczną obowiązywać po zapisaniu.</p>
            <div className="actions">
              <button
                className="secondary-button"
                disabled={pending}
                onClick={() => {
                  setLayout(saved);
                  setNotice('');
                  setError('');
                }}
              >
                Anuluj zmiany
              </button>
              <button className="primary-button" disabled={pending} onClick={() => void save()}>
                {pending ? 'Zapisywanie…' : 'Zapisz układ'}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
const descriptions: Record<Id, string> = {
  notifications: 'Przypomnienia i informacje skierowane do Ciebie.',
  warehouse: 'Dostępne materiały, narzędzia i alerty magazynowe.',
  messages: 'Ostatnie rozmowy i nieprzeczytane wiadomości.',
  calendar: 'Bieżące lub najbliższe spotkanie i jego szczegóły.',
};
