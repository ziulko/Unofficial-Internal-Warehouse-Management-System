import { cpSync, mkdirSync } from 'node:fs';
// Serve renderer resources locally. No invoice or resource request goes to an external CDN.
for (const name of ['cmaps', 'standard_fonts', 'wasm']) {
  const target = new URL('../public/pdf-assets/' + name + '/', import.meta.url);
  mkdirSync(target, { recursive: true });
  cpSync(new URL('../node_modules/pdfjs-dist/' + name + '/', import.meta.url), target, {
    recursive: true,
  });
}
