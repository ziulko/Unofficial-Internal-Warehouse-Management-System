import { displayText } from '@/lib/displayText';
import { useEffect, useRef, useState } from 'react';
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Buduję widok podglądu PDF i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola src.
 * @returns elementy React składające się na opisany widok
 */
export function PdfPreview({ src }: { src: string }) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    render = useRef<RenderTask | null>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(1),
    [width, setWidth] = useState(600),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [painting, setPainting] = useState(false);
  useEffect(() => {
    const node = host.current;
    if (!node) {
      return;
    }
    const observer = new ResizeObserver((entries) =>
      setWidth(Math.floor(entries[0].contentRect.width)),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    let task: ReturnType<typeof getDocument> | undefined;
    setDocument(null);
    setPage(1);
    setZoom(1);
    setError('');
    setLoading(true);
    void (async () => {
      try {
        const response = await fetch(src, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: abort.signal,
        });
        if (!response.ok) {
          if (response.status === 401) {
            window.dispatchEvent(new Event('session-expired'));
          }
          throw new Error('Nie można odczytać dokumentu. Sprawdź dostęp i odśwież listę.');
        }
        const bytes = await response.arrayBuffer();
        if (!active) {
          return;
        }
        if (bytes.byteLength > 10 * 1024 * 1024) {
          throw new Error('PDF przekracza 10 MB.');
        }
        task = getDocument({
          data: new Uint8Array(bytes),
          enableXfa: false,
          stopAtErrors: true,
          maxImageSize: 16_000_000,
          cMapUrl: '/pdf-assets/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdf-assets/standard_fonts/',
          wasmUrl: '/pdf-assets/wasm/',
        });
        const pdf = await task.promise;
        if (!active) {
          return;
        }
        if (pdf.numPages < 1 || pdf.numPages > 100) {
          throw new Error('PDF musi mieć od 1 do 100 stron.');
        }
        setDocument(pdf);
      } catch (e) {
        if (active) {
          setError(
            e instanceof Error && e.message.startsWith('Nie można')
              ? e.message
              : 'Nie udało się otworzyć PDF. Sprawdź, czy dokument jest poprawny i nie ma hasła.',
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
      abort.abort();
      render.current?.cancel();
      if (task) {
        void task.destroy();
      }
    };
  }, [src]);
  useEffect(() => {
    if (!document || !canvas.current || width < 1) {
      return;
    }
    let active = true;
    let current: RenderTask | undefined;
    const previous = render.current;
    previous?.cancel();
    setPainting(true);
    void (async () => {
      try {
        if (previous) {
          await previous.promise.catch(() => {});
        }
        if (!active) {
          return;
        }
        const pdfPage = await document.getPage(page);
        if (!active || !canvas.current) {
          return;
        }
        const base = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(
          2400 / base.width,
          Math.max(0.1, (width - 24) / base.width) *
            zoom *
            Math.min(window.devicePixelRatio || 1, 2),
        );
        const viewport = pdfPage.getViewport({ scale });
        const node = canvas.current;
        node.width = Math.ceil(viewport.width);
        node.height = Math.ceil(viewport.height);
        current = pdfPage.render({ canvas: node, viewport });
        render.current = current;
        await current.promise;
      } catch (e) {
        if (active && !(e instanceof Error && e.name === 'RenderingCancelledException')) {
          setError('Nie udało się narysować strony PDF.');
        }
      } finally {
        if (active) {
          setPainting(false);
        }
      }
    })();
    return () => {
      active = false;
      current?.cancel();
    };
  }, [document, page, zoom, width]);
  return (
    <div ref={host} className="pdf-viewer">
      {loading ? (
        <p role="status">Otwieranie PDF…</p>
      ) : error ? (
        <p role="alert" className="form-error">
          {displayText(error)}
        </p>
      ) : (
        document && (
          <>
            <div className="pdf-toolbar">
              <button
                type="button"
                className="secondary-button"
                disabled={page <= 1}
                onClick={() => setPage((v) => v - 1)}
              >
                Poprzednia strona
              </button>
              <span>
                Strona {page} / {document.numPages}
              </span>
              <button
                type="button"
                className="secondary-button"
                disabled={page >= document.numPages}
                onClick={() => setPage((v) => v + 1)}
              >
                Następna strona
              </button>
              <label>
                Powiększenie
                <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                  <option value="1">Dopasuj</option>
                  <option value="1.25">125%</option>
                  <option value="1.5">150%</option>
                  <option value="2">200%</option>
                </select>
              </label>
            </div>
            {painting && <p role="status">Wyświetlanie strony…</p>}
            <div className="pdf-canvas-scroll">
              <canvas
                ref={canvas}
                role="img"
                aria-label={displayText('Strona ' + page + ' faktury PDF')}
                style={{ width: zoom > 1 ? `${zoom * 100}%` : '100%' }}
              />
            </div>
          </>
        )
      )}
    </div>
  );
}
