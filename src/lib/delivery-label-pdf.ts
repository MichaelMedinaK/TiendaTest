import { randomInt } from 'node:crypto';

import { layoutMultilineText, PDFDocument, type PDFFont, type PDFPage, StandardFonts, TextAlignment } from 'pdf-lib';

import { validateDeliveryLocation, type DeliveryLocation } from './delivery-location';
import { ValidationError } from './errors';
import { requireText } from './validation';

const RECIPIENT_FIRST_NAMES = [
  'Lucia', 'Martina', 'Sofia', 'Valentina', 'Camila', 'Florencia', 'Agustina', 'Julieta', 'Carolina', 'Micaela',
  'Juan', 'Mateo', 'Santiago', 'Tomas', 'Nicolas', 'Federico', 'Martin', 'Facundo', 'Gonzalo', 'Diego',
] as const;
const RECIPIENT_LAST_NAMES = [
  'Gonzalez', 'Rodriguez', 'Fernandez', 'Lopez', 'Martinez', 'Garcia', 'Perez', 'Romero', 'Sosa', 'Alvarez',
  'Torres', 'Ruiz', 'Ramirez', 'Flores', 'Acosta', 'Benitez', 'Medina', 'Herrera', 'Suarez', 'Aguirre',
] as const;

const pick = <T>(values: readonly T[]) => values[randomInt(values.length)];

const LABEL_DATE = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric',
});

function drawTextInBounds(
  page: PDFPage,
  font: PDFFont,
  text: string,
  bounds: { x: number; y: number; width: number; height: number },
  maxSize: number,
  alignment = TextAlignment.Left,
) {
  for (let size = maxSize; size >= 7; size -= 0.5) {
    const { lines } = layoutMultilineText(text, { alignment, font, fontSize: size, bounds });
    if (lines.some((line) => line.width > bounds.width || line.y < bounds.y)) continue;
    for (const line of lines) page.drawText(line.text, { x: line.x, y: line.y, font, size });
    return lines[lines.length - 1].y;
  }
  throw new ValidationError('La direccion o la ubicacion no cabe en la etiqueta. Revisa la direccion del pedido');
}

export async function buildDeliveryLabelPdf(
  template: Uint8Array,
  address: string,
  deliveryLocation?: DeliveryLocation | null,
  downloadedAt = new Date(),
): Promise<Uint8Array> {
  const text = requireText(address, 'direccion', 500).normalize('NFC').replace(/\s+/g, ' ');
  const rawLocation = validateDeliveryLocation(deliveryLocation);
  const clean = (value: string | null) => value?.normalize('NFC').replace(/\s+/g, ' ') ?? null;
  const location = {
    postalCode: clean(rawLocation.postalCode),
    locality: clean(rawLocation.locality),
    neighborhood: clean(rawLocation.neighborhood),
  };
  const doc = await PDFDocument.load(template);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  if ([text, ...Object.values(location)].some((value) => value && [...value].some((char) => !supported.has(char.codePointAt(0)!)))) {
    throw new ValidationError('La direccion o la ubicacion contiene caracteres que no se pueden imprimir. Revisa la direccion del pedido');
  }

  const page = doc.getPage(0);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  drawTextInBounds(page, font, text, { x: 45.8, y: 360, width: 224, height: 26 }, 7.5);
  if (location.locality) {
    let size = 7.5;
    while (size > 4 && font.widthOfTextAtSize(location.locality, size) > 95) size -= 0.5;
    if (font.widthOfTextAtSize(location.locality, size) > 95) {
      throw new ValidationError('La localidad no cabe en la etiqueta. Revisa la direccion del pedido');
    }
    page.drawText(location.locality, { font, size, x: 145, y: 352 });
  }
  page.drawText(`Venta: ${randomInt(10_000_000, 100_000_000)}`, { font, size: 7.5, x: 45.8, y: 352 });
  const date = LABEL_DATE.format(downloadedAt);
  page.drawText(date, { font: bold, size: 13, x: 207 - bold.widthOfTextAtSize(date, 13) / 2, y: 310 });
  if (location.postalCode) {
    drawTextInBounds(page, bold, `CP: ${location.postalCode}`, { x: 147, y: 262, width: 123, height: 25 }, 11, TextAlignment.Center);
  }
  if (location.locality) {
    drawTextInBounds(page, bold, location.locality, { x: 147, y: 231, width: 123, height: 29 }, 13, TextAlignment.Center);
  }
  if (location.neighborhood) {
    drawTextInBounds(page, bold, location.neighborhood, { x: 147, y: 197, width: 123, height: 30 }, 12, TextAlignment.Center);
  }
  drawTextInBounds(page, font, text, { x: 62.4, y: 108, width: 208, height: 30 }, 9.5);
  if (location.neighborhood) {
    page.drawText('Barrio:', { font: bold, size: 9.5, x: 14, y: 68 });
    drawTextInBounds(page, font, location.neighborhood, { x: 62.4, y: 56, width: 208, height: 23 }, 9.5);
  }
  page.drawText('Destinatario:', { font: bold, size: 9.5, x: 14, y: 38 });
  page.drawText(`${pick(RECIPIENT_FIRST_NAMES)} ${pick(RECIPIENT_LAST_NAMES)}`, { font, size: 9.5, x: 80, y: 38 });
  return doc.save();
}
