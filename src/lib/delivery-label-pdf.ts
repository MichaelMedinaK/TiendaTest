import { layoutMultilineText, PDFDocument, StandardFonts, TextAlignment } from 'pdf-lib';

import { ValidationError } from './errors';
import { requireText } from './validation';

export async function buildDeliveryLabelPdf(template: Uint8Array, address: string): Promise<Uint8Array> {
  const text = requireText(address, 'direccion', 500).normalize('NFC').replace(/\s+/g, ' ');
  const doc = await PDFDocument.load(template);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  if ([...text].some((char) => !supported.has(char.codePointAt(0)!))) {
    throw new ValidationError('La direccion contiene caracteres que no se pueden imprimir. Usa letras, numeros y signos habituales');
  }

  // Puntos PDF medidos en el original; la caja termina antes del renglon de Referencia.
  const bounds = { x: 62.4, y: 108, width: 208, height: 30 };
  for (let size = 9.5; size >= 7.5; size -= 0.5) {
    const { lines } = layoutMultilineText(text, { alignment: TextAlignment.Left, font, fontSize: size, bounds });
    if (lines.some((line) => line.width > bounds.width || line.y < bounds.y)) continue;
    const page = doc.getPage(0);
    for (const line of lines) page.drawText(line.text, { x: line.x, y: line.y, font, size });
    return doc.save();
  }
  throw new ValidationError('La direccion no cabe en la etiqueta. Abreviala antes de descargar el PDF');
}
