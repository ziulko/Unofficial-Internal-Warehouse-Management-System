import { displayText } from '@/lib/displayText';
import { PdfPreview } from './PdfPreview';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
interface Context {
  departments: { id: number; name: string; canUpload: boolean }[];
  maxBytes: number;
}
interface Document {
  id: number;
  title: string;
  filename: string;
  size: number;
  pages: number;
  uploadedBy: string;
  uploadedAt: string;
}
/**
 * Buduję widok faktur PDF i wiążę jego dane z obsługą dostępnych akcji.
 * Nie przyjmuję argumentów.
 * @returns elementy React składające się na opisany widok
 */
export function InvoicesPage() {
  const [context, setContext] = useState<Context | null>(null),
    [department, setDepartment] = useState(''),
    [documents, setDocuments] = useState<Document[]>([]),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(0),
    [total, setTotal] = useState(0),
    [selected, setSelected] = useState<number | null>(null),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(''),
    [title, setTitle] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false),
    [loading, setLoading] = useState(false),
    [revision, setRevision] = useState(0);
  const input = useRef<HTMLInputElement>(null),
    nonce = useRef<string | null>(null),
    choice = useRef(0);
  useEffect(() => {
    let active = true;
    api<Context>('/invoices/context')
      .then((c) => {
        if (active) {
          setContext(c);
          setDepartment(String(c.departments[0]?.id || ''));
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
    if (!department) {
      return;
    }
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(
      () =>
        api<{ items: Document[]; total: number }>(
          '/invoices?departmentId=' +
            department +
            '&q=' +
            encodeURIComponent(search) +
            '&page=' +
            page,
        )
          .then((r) => {
            if (active) {
              setDocuments(r.items);
              setTotal(r.total);
            }
          })
          .catch((e) => {
            if (active) {
              setDocuments([]);
              setError(e.message);
            }
          })
          .finally(() => {
            if (active) {
              setLoading(false);
            }
          }),
      200,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [department, search, page, revision]);
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    nonce.current = null;
  }, [file, title, department]);
  /**
   * Usuwam wybór pliku i związany z nim podgląd.
   * Nie przyjmuję argumentów.
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function clearFile() {
    choice.current++;
    setFile(null);
    if (input.current) {
      input.current.value = '';
    }
  }
  /**
   * Wybieram element i aktualizuję stan formularza.
   * @param candidate kandydat do wyboru
   * @returns Promise zakończenia operacji
   */
  async function pick(candidate: File | undefined) {
    const token = ++choice.current;
    setError('');
    setNotice('');
    setFile(null);
    setSelected(null);
    if (!candidate) {
      return;
    }
    if (
      candidate.size === 0 ||
      candidate.size > (context?.maxBytes || 10 * 1024 * 1024) ||
      !candidate.name.toLowerCase().endsWith('.pdf')
    ) {
      setError('Wybierz plik PDF o wielkości do 10 MB.');
      if (input.current) {
        input.current.value = '';
      }
      return;
    }
    const header = new TextDecoder().decode(await candidate.slice(0, 5).arrayBuffer());
    if (token !== choice.current) {
      return;
    }
    if (header !== '%PDF-') {
      setError('Ten plik nie ma nagłówka PDF. Zmiana rozszerzenia na .pdf nie wystarczy.');
      if (input.current) {
        input.current.value = '';
      }
      return;
    }
    setFile(candidate);
    setTitle(candidate.name.replace(/\.pdf$/i, ''));
  }
  /**
   * Sprawdzam przesłany plik i zapisuję go z metadanymi wymaganymi przez moduł.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      return;
    }
    setPending(true);
    setError('');
    setNotice('');
    nonce.current ??= crypto.randomUUID();
    try {
      const csrf = await api<{ headerName: string; token: string }>('/auth/csrf');
      const body = new FormData();
      body.set('file', file);
      body.set('departmentId', department);
      body.set('requestId', nonce.current);
      body.set('title', title);
      const saved = await api<{ id: number }>('/invoices', {
        method: 'POST',
        headers: { [csrf.headerName]: csrf.token },
        body,
      });
      clearFile();
      setSelected(saved.id);
      setPage(0);
      setSearch('');
      setRevision((v) => v + 1);
      setNotice('PDF zweryfikowano i zapisano.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać faktury.');
    } finally {
      setPending(false);
    }
  }
  const canUpload = context?.departments.find((d) => d.id === Number(department))?.canUpload,
    document = documents.find((d) => d.id === selected),
    src = preview || (selected ? '/api/v1/invoices/' + selected + '/pdf' : '');
  return (
    <>
      <p className="eyebrow">DOKUMENTY KSIĘGOWE</p>
      <h1>Faktury</h1>
      <p className="muted">
        Dodawaj faktury w PDF i przeglądaj je obok listy dokumentów. Dostęp jest ograniczony do
        uprawnionych działów.
      </p>
      {error && (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {displayText(notice)}
        </p>
      )}
      {!context ? (
        <p>Ładowanie uprawnień…</p>
      ) : context.departments.length === 0 ? (
        <p className="warning-banner">
          Nie masz prawa odczytu faktur. Administrator może przyznać uprawnienia „Odczyt i podgląd
          faktur PDF” oraz „Dodawanie faktur PDF” w zakresie działu.
        </p>
      ) : (
        <>
          <label className="role-label">
            Dział dokumentów
            <select
              disabled={pending}
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                clearFile();
                setSelected(null);
                setPage(0);
                setSearch('');
                setDocuments([]);
                setError('');
                setNotice('');
              }}
            >
              {context.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {displayText(d.name)}
                </option>
              ))}
            </select>
          </label>
          <div className="invoice-layout">
            <div className="invoice-sidebar">
              {canUpload && (
                <section className="panel">
                  <h2>Dodaj fakturę PDF</h2>
                  <form onSubmit={upload}>
                    <fieldset disabled={pending} className="invoice-form">
                      <label>
                        Plik PDF *
                        <input
                          ref={input}
                          type="file"
                          accept=".pdf,application/pdf"
                          onChange={(e) => void pick(e.target.files?.[0])}
                        />
                      </label>
                      <p className="muted">
                        Maksymalnie 10 MB i 100 stron. Przy zapisie serwer sprawdza strukturę PDF;
                        dokumenty zabezpieczone hasłem, ze skryptami i osadzonymi plikami są
                        odrzucane.
                      </p>
                      {file && (
                        <>
                          <label>
                            Opis / numer faktury *
                            <input
                              required
                              maxLength={200}
                              value={title}
                              onChange={(e) => setTitle(e.target.value)}
                            />
                          </label>
                          <p className="muted">
                            {displayText(file.name)} · {(file.size / 1024).toFixed(0)} KB · jeszcze
                            niezapisana
                          </p>
                        </>
                      )}
                      <div className="actions">
                        <button className="primary-button" disabled={!file || pending}>
                          {pending ? 'Weryfikowanie i zapisywanie…' : 'Zapisz fakturę'}
                        </button>
                        {file && (
                          <button type="button" className="secondary-button" onClick={clearFile}>
                            Anuluj
                          </button>
                        )}
                      </div>
                    </fieldset>
                  </form>
                </section>
              )}
              <section className="panel">
                <h2>Zapisane dokumenty</h2>
                <label className="inventory-search">
                  Szukaj faktury
                  <input
                    type="search"
                    maxLength={100}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(0);
                    }}
                    placeholder="Opis, numer lub nazwa pliku"
                  />
                </label>
                {loading ? (
                  <p role="status">Ładowanie dokumentów…</p>
                ) : documents.length === 0 ? (
                  <p className="empty-state">Brak faktur spełniających kryteria.</p>
                ) : (
                  <ul className="invoice-list">
                    {documents.map((d) => (
                      <li key={d.id}>
                        <button
                          className={selected === d.id && !file ? 'selected' : ''}
                          aria-pressed={selected === d.id && !file}
                          onClick={() => {
                            clearFile();
                            setSelected(d.id);
                            setError('');
                          }}
                        >
                          <strong>{displayText(d.title)}</strong>
                          <span>
                            {displayText(d.filename)} · {d.pages} str. ·{' '}
                            {(d.size / 1024).toFixed(0)} KB
                          </span>
                          <small>
                            {d.uploadedBy} ·{' '}
                            {new Date(
                              /(?:Z|[+-]\d{2}:\d{2})$/.test(d.uploadedAt)
                                ? d.uploadedAt
                                : d.uploadedAt + 'Z',
                            ).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="pagination">
                  <button
                    className="secondary-button"
                    disabled={page === 0 || loading}
                    onClick={() => setPage((v) => v - 1)}
                  >
                    Poprzednia
                  </button>
                  <span>
                    {page + 1} · Dokumenty: {total}
                  </span>
                  <button
                    className="secondary-button"
                    disabled={(page + 1) * 20 >= total || loading}
                    onClick={() => setPage((v) => v + 1)}
                  >
                    Następna
                  </button>
                </div>
              </section>
            </div>
            <section className="panel invoice-preview">
              <div className="section-heading">
                <h2>
                  {displayText(file ? 'Podgląd przed zapisem' : document?.title || 'Podgląd PDF')}
                </h2>
                {selected && !file && (
                  <a
                    className="secondary-button"
                    href={'/api/v1/invoices/' + selected + '/pdf?download=true'}
                  >
                    Pobierz PDF
                  </a>
                )}
              </div>
              {src ? (
                <>
                  <p className="muted">
                    {file
                      ? 'Podgląd lokalnego pliku. Zapis nastąpi po weryfikacji na serwerze.'
                      : 'Dokument zapisany w aplikacji.'}
                  </p>
                  <PdfPreview src={src} />
                </>
              ) : (
                <div className="invoice-empty">
                  <p>Wybierz plik PDF lub dokument z listy.</p>
                  <p className="muted">Tutaj pojawi się podgląd faktury.</p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
