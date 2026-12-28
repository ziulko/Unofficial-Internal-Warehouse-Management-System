import { displayText } from '@/lib/displayText';
import { useEffect, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Settings {
  retentionDays: number;
  version: string;
}
/**
 * Buduję widok rozmów i wiadomości i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function ChatSettings() {
  const [data, setData] = useState<Settings | null>(null),
    [days, setDays] = useState(30),
    [ack, setAck] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    api<Settings>('/chat/settings')
      .then((d) => {
        if (active) {
          setData(d);
          setDays(d.retentionDays);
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
   * Zapisuję zmiany rozmów i wiadomości.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!data) {
      return;
    }
    setPending(true);
    setError('');
    setNotice('');
    try {
      await mutate('/chat/settings', {
        retentionDays: days,
        expectedVersion: data.version,
        acknowledgeShorterRetention: ack,
      });
      const d = await api<Settings>('/chat/settings');
      setData(d);
      setAck(false);
      setNotice('Zapisano okres retencji komunikatora. Zakładki nadal chronią wiadomości i pliki.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać.');
      const fresh = await api<Settings>('/chat/settings').catch(() => null);
      if (fresh) {
        setData(fresh);
        setDays(fresh.retentionDays);
        setAck(false);
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="panel">
      <h2>Komunikator - przechowywanie wiadomości</h2>
      <p className="muted">
        Niezapisane wiadomości i ich pliki są trwale usuwane po wybranej liczbie dni od wysłania.
        Zakładka zachowuje wiadomość wraz z załącznikami. Zwiększenie okresu nie przywróci danych
        już usuniętych.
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
        <form onSubmit={save}>
          <fieldset disabled={pending}>
            <div className="form-grid">
              <label>
                Retencja wiadomości (dni)
                <input
                  type="number"
                  min={1}
                  max={3650}
                  required
                  value={days}
                  onChange={(e) => {
                    setDays(Number(e.target.value));
                    setAck(false);
                  }}
                />
              </label>
            </div>
            {days < data.retentionDays && (
              <label className="checkbox-label warning-banner">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                Potwierdzam wcześniejsze trwałe usunięcie niezapisanych wiadomości i plików po
                skróceniu retencji.
              </label>
            )}
            <div className="actions">
              <button
                className="primary-button"
                disabled={pending || (days < data.retentionDays && !ack)}
              >
                Zapisz retencję komunikatora
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
