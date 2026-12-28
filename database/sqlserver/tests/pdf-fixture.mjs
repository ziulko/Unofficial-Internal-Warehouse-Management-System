// Minimal, real PDF with xref offsets; only synthetic test content.
/**
 * Tworzę niewielki dokument PDF używany wyłącznie w testach.
 * Dane wejściowe: pola script, label, DEMO, INVOICE, TEST, ONLY.
 * @returns bajty dokumentu PDF do testów
 */
export function pdfFixture({ script = false, label = 'DEMO INVOICE - TEST ONLY' } = {}) {
  const stream = `BT /F1 22 Tf 55 770 Td (${label}) Tj 0 -45 Td /F1 13 Tf (Invoice: DEMO/2026/001) Tj 0 -28 Td (Supplier: Example company) Tj 0 -28 Td (Cement 25 kg x 10 bags) Tj 0 -28 Td (Total: 249.00 PLN) Tj 0 -45 Td (Synthetic document for PDF preview tests.) Tj ET`;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R${script ? ' /OpenAction 6 0 R' : ''} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  if (script) {
    objects.push('<< /S /JavaScript /JS (app.alert\\(test\\)) >>');
  }
  let output = '%PDF-1.7\n',
    offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(output));
    output += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(output);
  output +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((o) => String(o).padStart(10, '0') + ' 00000 n \n')
      .join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}
