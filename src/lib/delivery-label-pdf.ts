import { layoutMultilineText, PDFDocument, type PDFFont, type PDFPage, StandardFonts, TextAlignment } from 'pdf-lib';

import { ValidationError } from './errors';
import { requireText } from './validation';

const LOCALITY = 'Capital Federal';
const LABEL_DATE = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric',
});

function drawAddress(page: PDFPage, font: PDFFont, text: string, bounds: { x: number; y: number; width: number; height: number }, maxSize: number) {
  for (let size = maxSize; size >= 7; size -= 0.5) {
    const { lines } = layoutMultilineText(text, { alignment: TextAlignment.Left, font, fontSize: size, bounds });
    if (lines.some((line) => line.width > bounds.width || line.y < bounds.y)) continue;
    for (const line of lines) page.drawText(line.text, { x: line.x, y: line.y, font, size });
    return lines[lines.length - 1].y;
  }
  throw new ValidationError('La direccion no cabe en la etiqueta. Abreviala en el pedido antes de descargar el PDF');
}

export async function buildDeliveryLabelPdf(template: Uint8Array, address: string, downloadedAt = new Date()): Promise<Uint8Array> {
  const text = requireText(address, 'direccion', 500).normalize('NFC').replace(/\s+/g, ' ');
  const doc = await PDFDocument.load(template);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  if ([...text].some((char) => !supported.has(char.codePointAt(0)!))) {
    throw new ValidationError('La direccion contiene caracteres que no se pueden imprimir. Usa letras, numeros y signos habituales');
  }

  const page = doc.getPage(0);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const lastStreetY = drawAddress(page, font, text, { x: 45.8, y: 360, width: 224, height: 26 }, 7.5);
  page.drawText(LOCALITY, { font, size: 7.5, x: 45.8, y: lastStreetY - 9 });
  const date = LABEL_DATE.format(downloadedAt);
  page.drawText(date, { font: bold, size: 13, x: 207 - bold.widthOfTextAtSize(date, 13) / 2, y: 310 });
  page.drawText(LOCALITY, { font: bold, size: 13, x: 211 - bold.widthOfTextAtSize(LOCALITY, 13) / 2, y: 236 });
  drawAddress(page, font, text, { x: 62.4, y: 108, width: 208, height: 30 }, 9.5);
  return doc.save();
}
