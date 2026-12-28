import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, mutate } from '@/lib/api';
interface Context {
  userId: number;
  maxWords: number;
  maxCharacters: number;
  maxAttachments: number;
  maxFileBytes: number;
  retentionDays: number;
  canUseEcho: boolean;
}
interface Channel {
  id: number;
  name: string;
  kind: string;
  lastActivity: string;
  unread: number;
  preview: string | null;
}
interface Contact {
  id: number;
  name: string;
  username: string;
  echo?: boolean;
  enabled?: boolean;
}
interface Detail {
  id: number;
  name: string;
  kind: string;
  version: string;
  canManage: boolean;
  members: Contact[];
}
interface Attachment {
  id: string;
  filename: string;
  size: number;
  sha256: string;
}
interface ReminderTool {
  assignmentId: number;
  assetId: number;
  tag: string;
  serialNumber: string | null;
  name: string;
  sku: string;
  issuedAt: string;
  kitJson: string;
}
interface Message {
  toolReminderJson?: string | null;
  id: number;
  channelId: number;
  senderId: number;
  sender: string;
  body: string;
  createdAt: string;
  saved: boolean;
  preserved: boolean;
  attachments: Attachment[];
}
interface Page {
  items: Message[];
  hasMore: boolean;
}
/**
 * Formatuję datę wiadomości z dniem, skrótem miesiąca i godziną w lokalnej strefie przeglądarki.
 * @param value wartość wejściowa do sprawdzenia lub przekształcenia
 * @returns polski opis daty i godziny wiadomości
 */
const when = (value: string) =>
  new Intl.DateTimeFormat('pl-PL', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
/**
 * Łączę pobrane wiadomości z bieżącą listą bez powielania wpisów.
 * @param old poprzedni stan danych
 * @param fresh nowo pobrane wiadomości do połączenia z dotychczasową listą
 * @returns lista przygotowanych wartości
 */
const merge = (old: Message[], fresh: Message[]) =>
  [...new Map([...old, ...fresh].map((m) => [m.id, m])).values()].sort((a, b) => a.id - b.id);
/**
 * Buduję widok rozmów i wiadomości i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola initialChannel.
 * @returns elementy React składające się na opisany widok
 */
export function ChatPage({ initialChannel }: { initialChannel?: number }) {
  const [context, setContext] = useState<Context | null>(null),
    [channels, setChannels] = useState<Channel[]>([]),
    [selected, setSelected] = useState<number | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [messages, setMessages] = useState<Message[]>([]),
    [older, setOlder] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [draft, setDraft] = useState(''),
    [uploads, setUploads] = useState<File[]>([]),
    [sending, setSending] = useState(false),
    [revision, setRevision] = useState(0),
    [saving, setSaving] = useState<number | null>(null);
  const [editingGroup, setEditingGroup] = useState<Detail | null>(null);
  const [mode, setMode] = useState<'DIRECT' | 'GROUP' | 'EDIT' | null>(null),
    [query, setQuery] = useState(''),
    [contacts, setContacts] = useState<Contact[]>([]),
    [chosen, setChosen] = useState<Contact[]>([]),
    [groupName, setGroupName] = useState(''),
    [modalPending, setModalPending] = useState(false),
    [savedView, setSavedView] = useState(false),
    [saved, setSaved] = useState<Message[]>([]),
    [savedMore, setSavedMore] = useState(false),
    [focusId, setFocusId] = useState<number | null>(null),
    [leaving, setLeaving] = useState(false);
  const log = useRef<HTMLDivElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    messagesRef = useRef<Message[]>([]),
    follow = useRef(true),
    nonce = useRef<string | null>(null),
    activeId = useRef<number | null>(null),
    lastRead = useRef(0),
    drafts = useRef(new Map<number, { body: string; files: File[]; nonce: string | null }>());
  useEffect(() => {
    if (initialChannel) {
      switchChannel(initialChannel);
    }
  }, [initialChannel]);
  useEffect(() => {
    messagesRef.current = messages;
    if (follow.current && log.current) {
      log.current.scrollTop = log.current.scrollHeight;
    }
  }, [messages]);
  useEffect(() => {
    let active = true,
      busy = false;
    /**
     * Odświeżam dane rozmów i wiadomości.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończenia operacji
     */
    async function refresh() {
      if (busy || document.hidden) {
        return;
      }
      busy = true;
      try {
        const [c, list] = await Promise.all([
          api<Context>('/chat/context'),
          api<Channel[]>('/chat/channels'),
        ]);
        if (active) {
          setContext((old) => {
            if (old && old.retentionDays !== c.retentionDays) {
              setRevision((r) => r + 1);
            }
            return c;
          });
          setChannels(list);
        }
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : 'Nie udało się pobrać rozmów.');
        }
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 3000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  useEffect(() => {
    if (selected === null || savedView) {
      return;
    }
    let active = true,
      busy = false,
      ticks = 0;
    activeId.current = selected;
    messagesRef.current = [];
    setMessages([]);
    setDetail(null);
    setLoading(true);
    setLeaving(false);
    lastRead.current = 0;
    follow.current = true;
    /**
     * Oznaczam wiadomości jako przeczytane do ostatniego id z przekazanej listy, jeśli przekracza lokalny znacznik odczytu.
     * @param items elementy do przetworzenia
     * @returns Promise zakończenia operacji
     */
    async function read(items: Message[]) {
      const id = items.at(-1)?.id;
      if (id && id > lastRead.current) {
        await mutate('/chat/channels/' + selected + '/read', { throughId: id });
        lastRead.current = id;
      }
    }
    /**
     * Przygotowuję stan początkowy rozmów i wiadomości.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończenia operacji
     */
    async function initial() {
      try {
        const [d, p] = await Promise.all([
          api<Detail>('/chat/channels/' + selected),
          api<Page>(
            '/chat/channels/' +
              selected +
              '/messages' +
              (focusId ? '?before=' + (focusId + 1) : ''),
          ),
        ]);
        if (active) {
          setDetail(d);
          setMessages(p.items);
          messagesRef.current = p.items;
          setOlder(p.hasMore);
          await read(p.items);
        }
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : 'Rozmowa jest niedostępna.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    /**
     * Odświeżam stan cyklicznie dla rozmów i wiadomości.
     * Nie przyjmuję argumentów.
     * @returns Promise zakończenia operacji
     */
    async function poll() {
      if (!active || busy || document.hidden) {
        return;
      }
      busy = true;
      try {
        const d = await api<Detail>('/chat/channels/' + selected);
        if (!active) {
          return;
        }
        setDetail(d);
        if (!focusId) {
          const last = messagesRef.current.at(-1)?.id;
          const p = await api<Page>(
            '/chat/channels/' + selected + '/messages' + (last ? '?after=' + last : ''),
          );
          if (active && p.items.length) {
            setMessages((old) => merge(old, p.items));
            messagesRef.current = merge(messagesRef.current, p.items);
            await read(p.items);
          }
        }
        if (++ticks % 10 === 0 && !focusId) {
          const p = await api<Page>('/chat/channels/' + selected + '/messages');
          if (active) {
            const known = new Set(p.items.map((m) => m.id)),
              edge = p.items[0]?.id ?? 0;
            setMessages((old) =>
              merge(
                old.filter((m) => m.id < edge || known.has(m.id)),
                p.items,
              ),
            );
          }
        }
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : 'Połączenie jest chwilowo niedostępne.');
        }
      } finally {
        busy = false;
      }
    }
    busy = true;
    void initial().finally(() => {
      busy = false;
    });
    const timer = window.setInterval(poll, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selected, savedView, focusId, revision]);
  useEffect(() => {
    if (!mode) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(
      () =>
        api<Contact[]>('/chat/contacts?q=' + encodeURIComponent(query))
          .then((p) => {
            if (active) {
              setContacts(p);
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
  }, [mode, query]);
  useEffect(() => {
    if (!savedView) {
      return;
    }
    let active = true;
    setLoading(true);
    api<Message[]>('/chat/bookmarks')
      .then((p) => {
        if (active) {
          setSaved(p);
          setSavedMore(p.length === 50);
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
  }, [savedView, revision]);
  /**
   * Przełączam kanał widoku i odczytywane dane.
   * @param id identyfikator zasobu objętego operacją rozmów i wiadomości
   * @param focus identyfikator wiadomości, do której otwieram rozmowę; null wybiera najnowsze wiadomości
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function switchChannel(id: number, focus: number | null = null) {
    if (selected !== null) {
      drafts.current.set(selected, { body: draft, files: uploads, nonce: nonce.current });
    }
    const remembered = drafts.current.get(id);
    setDraft(remembered?.body || '');
    setUploads(remembered?.files || []);
    nonce.current = remembered?.nonce || null;
    setSelected(id);
    setSavedView(false);
    setFocusId(focus);
    setError('');
    setNotice('');
    if (fileInput.current) {
      fileInput.current.value = '';
    }
  }
  /**
   * Otwieram formularz wyboru rozmówców lub edycji grupy i zeruję wyszukiwanie.
   * @param mode tryb wyboru rozmówców: DIRECT, GROUP albo EDIT
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function open(mode: 'DIRECT' | 'GROUP' | 'EDIT') {
    setEditingGroup(mode === 'EDIT' ? detail : null);
    setMode(mode);
    setQuery('');
    setContacts([]);
    setError('');
    setChosen(mode === 'EDIT' ? detail?.members.filter((m) => m.id !== context?.userId) || [] : []);
    setGroupName(mode === 'EDIT' ? detail?.name || '' : '');
  }
  /**
   * Odnajduję lub tworzę rozmowę bezpośrednią między wskazanymi kontami.
   * @param contact wybrany rozmówca
   * @returns Promise zakończenia operacji
   */
  async function direct(contact: Contact) {
    setModalPending(true);
    setError('');
    try {
      const r = await mutate<{ id: number }>('/chat/direct', { userId: contact.id });
      setMode(null);
      switchChannel(r.id);
      setChannels(await api<Channel[]>('/chat/channels'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się otworzyć rozmowy.');
    } finally {
      setModalPending(false);
    }
  }
  /**
   * Przygotowuję grupę w zakresie rozmów i wiadomości.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function group(e: FormEvent) {
    e.preventDefault();
    setModalPending(true);
    setError('');
    try {
      if (mode === 'EDIT' && editingGroup) {
        await mutate('/chat/channels/' + editingGroup.id + '/members', {
          name: groupName,
          memberIds: chosen.map((p) => p.id),
          expectedVersion: editingGroup.version,
        });
        setRevision((r) => r + 1);
      } else {
        const r = await mutate<{ id: number }>('/chat/groups', {
          name: groupName,
          memberIds: chosen.map((p) => p.id),
        });
        switchChannel(r.id);
      }
      setMode(null);
      setChannels(await api<Channel[]>('/chat/channels'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zapisać grupy.');
    } finally {
      setModalPending(false);
    }
  }
  /**
   * Wysyłam tekst i wybrane pliki jako multipart z CSRF; nonce pozwala ponowić próbę bez utworzenia drugiej wiadomości.
   * @param e zdarzenie interfejsu
   * @returns Promise zakończenia operacji
   */
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!selected || !context) {
      return;
    }
    if (
      draft.length > context.maxCharacters ||
      (draft.match(/\S+/gu) || []).length > context.maxWords
    ) {
      setError('Wiadomość przekracza 500 słów lub 4000 znaków.');
      return;
    }
    const channel = selected;
    setSending(true);
    setError('');
    nonce.current ??= crypto.randomUUID();
    const data = new FormData();
    data.append(
      'payload',
      new Blob([JSON.stringify({ body: draft, clientId: nonce.current })], {
        type: 'application/json',
      }),
    );
    for (const f of uploads) {
      data.append('files', f);
    }
    try {
      const csrf = await api<{ headerName: string; token: string }>('/auth/csrf');
      const m = await api<Message>('/chat/channels/' + channel + '/messages', {
        method: 'POST',
        headers: { [csrf.headerName]: csrf.token },
        body: data,
      });
      if (activeId.current === channel) {
        follow.current = true;
        setMessages((old) => merge(old, [m]));
        messagesRef.current = merge(messagesRef.current, [m]);
        setDraft('');
        setUploads([]);
        nonce.current = null;
        drafts.current.delete(channel);
        if (fileInput.current) {
          fileInput.current.value = '';
        }
        const p = await api<Page>('/chat/channels/' + channel + '/messages?after=' + m.id).catch(
          () => null,
        );
        if (p && activeId.current === channel) {
          setMessages((old) => merge(old, p.items));
        }
      }
      const fresh = await api<Channel[]>('/chat/channels').catch(() => null);
      if (fresh) {
        setChannels(fresh);
      }
    } catch (e) {
      setError(
        (e instanceof Error ? e.message : 'Nie udało się wysłać.') +
          ' Treść i pliki pozostają w formularzu; możesz ponowić wysyłanie.',
      );
    } finally {
      setSending(false);
    }
  }
  /**
   * Przełączam stan zaznaczenia wybranego elementu.
   * @param m wiadomość lub element listy
   * @returns Promise zakończenia operacji
   */
  async function toggle(m: Message) {
    setSaving(m.id);
    setError('');
    try {
      const state = await mutate<{ saved: boolean; preserved: boolean }>(
        '/chat/messages/' + m.id + '/bookmark',
        { saved: !m.saved },
      );
      setMessages((old) =>
        old
          .map((item) => (item.id === m.id ? { ...item, ...state } : item))
          .filter(
            (item) =>
              item.preserved ||
              new Date(item.createdAt).getTime() >=
                Date.now() - (context?.retentionDays ?? 30) * 86400000,
          ),
      );
      if (savedView) {
        setSaved((old) => old.filter((item) => item.id !== m.id));
      }
      setNotice(
        m.saved
          ? 'Usunięto Twoją zakładkę. Inna osoba może nadal zachowywać tę wiadomość.'
          : 'Wiadomość i jej załączniki są zachowane bez limitu czasu, dopóki istnieje zakładka.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się zmienić zakładki.');
    } finally {
      setSaving(null);
    }
  }
  /**
   * Pobieram wcześniejszą stronę historii rozmowy.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function loadOlder() {
    if (!selected || !messages.length) {
      return;
    }
    const current = selected,
      height = log.current?.scrollHeight || 0;
    setLoading(true);
    follow.current = false;
    try {
      const p = await api<Page>('/chat/channels/' + current + '/messages?before=' + messages[0].id);
      if (activeId.current === current) {
        setMessages((old) => merge(p.items, old));
        setOlder(p.hasMore);
        requestAnimationFrame(() => {
          if (log.current) {
            log.current.scrollTop = log.current.scrollHeight - height;
          }
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się pobrać historii.');
    } finally {
      setLoading(false);
    }
  }
  /**
   * Pobieram wcześniejszą stronę zapisanych wiadomości.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function savedOlder() {
    setLoading(true);
    try {
      const p = await api<Message[]>('/chat/bookmarks?before=' + saved.at(-1)?.id);
      setSaved((old) => [...old, ...p]);
      setSavedMore(p.length === 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się pobrać zakładek.');
    } finally {
      setLoading(false);
    }
  }
  /**
   * Sprawdzam wybrane załączniki i dodaję je do przygotowywanej wiadomości.
   * @param list pliki wskazane w polu załączników
   * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
   */
  function pickFiles(list: FileList | null) {
    if (!context || !list) {
      return;
    }
    const next = [...uploads, ...Array.from(list)];
    if (
      next.length > context.maxAttachments ||
      next.some((f) => f.size < 1 || f.size > context.maxFileBytes)
    ) {
      setError('Wybierz do 5 niepustych plików, każdy do 10 MB.');
      return;
    }
    setUploads(next);
    nonce.current = null;
  }
  /**
   * Usuwam członkostwo w grupie i wynikający z niego dostęp do rozmowy.
   * Nie przyjmuję argumentów.
   * @returns Promise zakończenia operacji
   */
  async function leave() {
    if (!selected) {
      return;
    }
    setModalPending(true);
    try {
      await mutate('/chat/channels/' + selected + '/leave');
      setSelected(null);
      activeId.current = null;
      setDetail(null);
      setMessages([]);
      setLeaving(false);
      setChannels(await api<Channel[]>('/chat/channels'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się opuścić grupy.');
    } finally {
      setModalPending(false);
    }
  }
  /**
   * Renderuję wiadomość z nadawcą, terminem, zakładką, załącznikami i ewentualną tabelą przypomnienia o narzędziach.
   * @param m wiadomość lub element listy
   * @param bookmark flaga renderowania wiadomości w widoku zapisanych zakładek
   * @returns element JSX wiadomości, w widoku zakładek również z przejściem do rozmowy
   */
  function renderMessage(m: Message, bookmark = false) {
    return (
      <article key={m.id} className={`chat-message${m.senderId === context?.userId ? ' own' : ''}`}>
        <div className="chat-message-meta">
          <strong>{displayText(m.sender)}</strong>
          <time dateTime={m.createdAt}>{when(m.createdAt)}</time>
          <button
            className={m.saved ? 'chat-saved' : ''}
            aria-label={displayText(
              m.saved ? 'Usuń zakładkę wiadomości ' + m.id : 'Zapisz na stałe wiadomość ' + m.id,
            )}
            title={displayText(m.saved ? 'Usuń moją zakładkę' : 'Zachowaj wiadomość i pliki')}
            disabled={saving === m.id}
            onClick={() => void toggle(m)}
          >
            {m.saved ? '★' : '☆'}
          </button>
        </div>
        {m.body && <p>{displayText(m.body)}</p>}
        {m.toolReminderJson && <ToolReminder json={m.toolReminderJson} />}{' '}
        {m.attachments.length > 0 && (
          <ul className="chat-attachments">
            {m.attachments.map((f) => (
              <li key={f.id}>
                <a href={'/api/v1/chat/attachments/' + f.id} download>
                  {displayText(f.filename)}
                </a>
                <small>
                  {(f.size / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} KB
                </small>
                <details>
                  <summary>Suma kontrolna</summary>
                  <code>{f.sha256}</code>
                </details>
              </li>
            ))}
          </ul>
        )}
        {m.preserved && <small className="chat-preserved">Zachowana zakładką</small>}
        {bookmark && (
          <button className="secondary-button" onClick={() => switchChannel(m.channelId, m.id)}>
            Otwórz rozmowę przy tej wiadomości
          </button>
        )}
      </article>
    );
  }
  const words = (draft.match(/\S+/gu) || []).length;
  return (
    <>
      <div className="section-heading">
        <div>
          <p className="eyebrow">ROZMOWY I WSPÓŁPRACA</p>
          <h1>Komunikacja</h1>
        </div>
        <div className="actions">
          <button className="secondary-button" disabled={sending} onClick={() => open('DIRECT')}>
            Nowa rozmowa
          </button>
          <button className="primary-button" disabled={sending} onClick={() => open('GROUP')}>
            + Nowa grupa
          </button>
        </div>
      </div>
      <p className="muted">
        Twoje rozmowy prywatne i grupy. Wiadomości znikają po {context?.retentionDays ?? 30} dniach;
        zakładka zachowuje daną wiadomość wraz z załącznikami.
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
      {mode && (
        <section className="panel chat-new" aria-label="Wybór rozmówców">
          <div className="section-heading">
            <h2>
              {mode === 'DIRECT'
                ? 'Rozpocznij rozmowę'
                : mode === 'EDIT'
                  ? 'Skład i nazwa grupy'
                  : 'Nowa grupa'}
            </h2>
            <button
              className="secondary-button"
              disabled={modalPending}
              onClick={() => setMode(null)}
            >
              Zamknij wybór rozmówców
            </button>
          </div>
          <form onSubmit={group}>
            <fieldset disabled={modalPending}>
              {mode !== 'DIRECT' && (
                <label>
                  Nazwa grupy
                  <input
                    required
                    maxLength={160}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                  />
                </label>
              )}
              <label>
                Szukaj osoby
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Imię, nazwisko lub login"
                />
              </label>
              {mode !== 'DIRECT' && (
                <div className="chat-chosen">
                  {chosen.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => setChosen((old) => old.filter((x) => x.id !== p.id))}
                    >
                      {displayText(p.name)} ×
                    </button>
                  ))}
                </div>
              )}
              <div className="chat-contact-list">
                {contacts
                  .filter((p) => mode === 'DIRECT' || !p.echo)
                  .map((p) =>
                    mode === 'DIRECT' ? (
                      <button
                        type="button"
                        className="chat-contact"
                        key={p.id}
                        onClick={() => void direct(p)}
                      >
                        <strong>{displayText(p.name)}</strong>
                        <small>
                          {p.echo ? 'Tylko administratorzy · odsyła treść i pliki' : p.username}
                        </small>
                      </button>
                    ) : (
                      <label className="chat-contact" key={p.id}>
                        <input
                          type="checkbox"
                          checked={chosen.some((c) => c.id === p.id)}
                          onChange={(e) =>
                            setChosen((old) =>
                              e.target.checked ? [...old, p] : old.filter((c) => c.id !== p.id),
                            )
                          }
                        />
                        <span>
                          {displayText(p.name)}
                          <small>{p.username}</small>
                        </span>
                      </label>
                    ),
                  )}
              </div>
              <p className="muted">
                Wyszukiwanie pokazuje do 40 osób. Grupa może mieć do 100 członków. Nowi członkowie
                widzą wiadomości wysłane po ich dołączeniu.
              </p>
            </fieldset>
            {mode !== 'DIRECT' && (
              <div className="actions">
                <button className="primary-button" disabled={modalPending || chosen.length === 0}>
                  Zapisz grupę
                </button>
              </div>
            )}
          </form>
        </section>
      )}
      <div className="chat-layout">
        <aside className="chat-conversations" aria-label="Lista rozmów">
          <button
            className={`chat-bookmarks${savedView ? ' active' : ''}`}
            disabled={sending}
            onClick={() => setSavedView(true)}
          >
            ★ Zapisane wiadomości
          </button>
          {channels.length === 0 ? (
            <p className="muted chat-empty">
              Brak rozmów. Wybierz „Nowa rozmowa”, aby napisać do kogoś.
            </p>
          ) : (
            channels.map((c) => (
              <button
                disabled={sending}
                key={c.id}
                className={`chat-channel${!savedView && selected === c.id ? ' active' : ''}`}
                aria-pressed={!savedView && selected === c.id}
                onClick={() => switchChannel(c.id)}
              >
                <span className="chat-avatar">
                  {displayText(
                    c.kind === 'GROUP'
                      ? '♧'
                      : c.kind === 'ECHO'
                        ? '↔'
                        : c.name.slice(0, 1).toUpperCase(),
                  )}
                </span>
                <span>
                  <strong>{displayText(c.name)}</strong>
                  <small>{displayText(c.preview || 'Rozpocznij rozmowę')}</small>
                </span>
                {c.unread > 0 && (
                  <b
                    className="chat-unread"
                    aria-label={displayText('Nieprzeczytane: ' + c.unread)}
                  >
                    {c.unread > 99 ? '99+' : c.unread}
                  </b>
                )}
              </button>
            ))
          )}
        </aside>
        <section
          className="chat-thread"
          aria-label={displayText(savedView ? 'Zapisane wiadomości' : 'Wiadomości')}
        >
          {savedView ? (
            <>
              <header className="chat-thread-header">
                <h2>Zapisane wiadomości</h2>
                <p className="muted">
                  Zakładka chroni tę wiadomość i pliki przed retencją. Dostęp nadal wymaga
                  członkostwa w rozmowie.
                </p>
              </header>
              <div className="chat-log">
                {loading && saved.length === 0 ? (
                  <p role="status">Ładowanie zakładek…</p>
                ) : saved.length === 0 ? (
                  <p className="chat-empty muted">Nie masz zapisanych wiadomości.</p>
                ) : (
                  saved.map((m) => renderMessage(m, true))
                )}
                {savedMore && (
                  <button
                    className="secondary-button"
                    disabled={loading}
                    onClick={() => void savedOlder()}
                  >
                    Starsze zakładki
                  </button>
                )}
              </div>
            </>
          ) : selected !== null ? (
            <>
              <header className="chat-thread-header">
                <div className="section-heading">
                  <h2>{displayText(detail?.name || 'Ładowanie rozmowy…')}</h2>
                  {detail?.kind === 'GROUP' &&
                    (detail.canManage ? (
                      <button className="secondary-button" onClick={() => open('EDIT')}>
                        Zarządzaj grupą
                      </button>
                    ) : (
                      <button
                        className="secondary-button"
                        disabled={sending}
                        onClick={() => setLeaving(true)}
                      >
                        Opuść grupę
                      </button>
                    ))}
                </div>
                {detail && (
                  <details>
                    <summary className="muted">
                      {detail.members.length} uczestników ·{' '}
                      {detail.kind === 'ECHO'
                        ? 'Rozmówca testowy'
                        : detail.kind === 'GROUP'
                          ? 'Grupa'
                          : 'Rozmowa prywatna'}
                    </summary>
                    <ul className="chat-member-list">
                      {detail.members.map((p) => (
                        <li key={p.id}>
                          {displayText(p.name)}
                          {p.enabled === false && !p.echo ? ' · konto nieaktywne' : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {detail?.kind === 'ECHO' && (
                  <p className="muted">
                    Test odsyła tę samą treść i te same bajty plików. Możesz porównać sumy SHA-256
                    załączników.
                  </p>
                )}
                {focusId && (
                  <button className="secondary-button" onClick={() => setFocusId(null)}>
                    Przejdź do najnowszych wiadomości
                  </button>
                )}
                {leaving && (
                  <div className="warning-banner">
                    <p>Po opuszczeniu grupy stracisz dostęp do jej wiadomości i plików.</p>
                    <button
                      className="secondary-button"
                      disabled={modalPending}
                      onClick={() => setLeaving(false)}
                    >
                      Zostań w grupie
                    </button>
                    <button
                      className="primary-button"
                      disabled={modalPending}
                      onClick={() => void leave()}
                    >
                      Potwierdź opuszczenie
                    </button>
                  </div>
                )}
              </header>
              <div
                className="chat-log"
                ref={log}
                role="log"
                aria-label="Historia rozmowy"
                onScroll={() => {
                  if (log.current) {
                    follow.current =
                      log.current.scrollHeight - log.current.scrollTop - log.current.clientHeight <
                      100;
                  }
                }}
              >
                {older && (
                  <button
                    className="secondary-button chat-older"
                    disabled={loading}
                    onClick={() => void loadOlder()}
                  >
                    Starsze wiadomości
                  </button>
                )}
                {loading && messages.length === 0 ? (
                  <p role="status">Ładowanie wiadomości…</p>
                ) : messages.length === 0 ? (
                  <p className="chat-empty muted">Napisz pierwszą wiadomość.</p>
                ) : (
                  messages.map((m) => renderMessage(m))
                )}
              </div>
              <form className="chat-compose" onSubmit={send}>
                <label className="sr-only" htmlFor="chat-message">
                  Wiadomość
                </label>
                <textarea
                  id="chat-message"
                  value={draft}
                  disabled={sending || !detail}
                  rows={3}
                  placeholder="Napisz wiadomość…"
                  onChange={(e) => {
                    setDraft(e.target.value);
                    nonce.current = null;
                  }}
                />
                <div className="chat-upload-list">
                  {uploads.map((f, i) => (
                    <span key={i}>
                      {displayText(f.name)}{' '}
                      <button
                        type="button"
                        aria-label={displayText('Usuń załącznik ' + f.name)}
                        disabled={sending}
                        onClick={() => {
                          setUploads((old) => old.filter((_, index) => index !== i));
                          nonce.current = null;
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="chat-compose-actions">
                  <label className="secondary-button chat-file-picker">
                    Dodaj pliki
                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      disabled={sending || !detail}
                      onChange={(e) => {
                        pickFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <small
                    className={words > 500 || draft.length > 4000 ? 'attention-text' : 'muted'}
                  >
                    {words}/500 słów · {draft.length}/4000 znaków · do 5 plików po 10 MB
                  </small>
                  <button
                    className="primary-button"
                    disabled={
                      sending ||
                      !detail ||
                      (!draft.trim() && uploads.length === 0) ||
                      words > 500 ||
                      draft.length > 4000
                    }
                  >
                    {sending ? 'Wysyłanie…' : 'Wyślij'}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="chat-start">
              <span className="chat-start-icon">☏</span>
              <h2>Porozmawiaj z zespołem</h2>
              <p className="muted">
                Wybierz rozmowę po lewej lub rozpocznij nową. Na liście są tylko Twoje rozmowy i
                grupy, do których należysz.
              </p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/**
 * Pokazuję w rozmowie przypomnienie z listą narzędzi przekazanych odbiorcy.
 * Dane wejściowe: pola json.
 * @returns elementy React składające się na opisany widok
 */
function ToolReminder({ json }: { json: string }) {
  let tools: ReminderTool[];
  try {
    tools = JSON.parse(json);
  } catch {
    return <p>Nie udało się odczytać listy narzędzi.</p>;
  }
  return (
    <div className="tool-reminder">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Narzędzie / karta</th>
              <th>Data wydania</th>
              <th>Przekazany zestaw</th>
            </tr>
          </thead>
          <tbody>
            {tools.map((t) => (
              <tr key={t.assignmentId}>
                <td>
                  <strong>{t.tag}</strong>
                  <details>
                    <summary>Karta: {displayText(t.name)}</summary>
                    <p>
                      SKU: {t.sku}
                      <br />
                      SN: {t.serialNumber || 'Nie podano'}
                      <br />
                      ID urządzenia: {t.assetId}
                    </p>
                    <button
                      className="secondary-button"
                      onClick={() => window.dispatchEvent(new Event('open-own-tools'))}
                    >
                      Aktualne rozliczenie w moim profilu
                    </button>
                  </details>
                </td>
                <td>
                  {new Date(t.issuedAt).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                </td>
                <td>
                  <ReminderKit json={t.kitJson} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>Stan z chwili wysłania. Aktualne zwroty sprawdzisz w swoim profilu.</small>
    </div>
  );
}
/**
 * Pokazuję wyposażenie narzędzia w przypomnieniu dla odbiorcy.
 * Dane wejściowe: pola json.
 * @returns elementy React składające się na opisany widok
 */
function ReminderKit({ json }: { json: string }) {
  try {
    const items = JSON.parse(json) as { name: string; quantity: number; serialNumber?: string }[];
    return items.length ? (
      <ul>
        {items.map((i, n) => (
          <li key={n}>
            {displayText(i.name)} × {i.quantity}
            {i.serialNumber ? ' · SN ' + i.serialNumber : ''}
          </li>
        ))}
      </ul>
    ) : (
      <span>Starsze wydanie - brak listy</span>
    );
  } catch {
    return <span>Brak danych zestawu</span>;
  }
}
