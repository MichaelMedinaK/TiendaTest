import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';

import { buildDeliveryLabelPdf } from '../src/lib/delivery-label-pdf';
import { locationFromGeocoding } from '../src/lib/delivery-location';
import { prepareDeliveryLabelTemplate } from '../src/lib/delivery-label-template';

async function labelLines(pdfBytes: Uint8Array) {
  const pdf = await PDFDocument.load(pdfBytes);
  const content = pdf.getPage(0).node.Contents();
  assert.ok(content instanceof PDFArray);
  const ops = content.asArray().map((ref) => {
    const stream = pdf.context.lookup(ref);
    assert.ok(stream instanceof PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii');
  }).join('\n');
  const lines = [...ops.matchAll(/\/Helvetica(?:-Bold)?-\d+ ([\d.]+) Tf\s+\d+ TL\s+1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+<([0-9A-F]+)> Tj/g)]
    .map(([, size, x, y, hex]) => ({
      size: Number(size), x: Number(x), y: Number(y), text: Buffer.from(hex, 'hex').toString('latin1'),
    }));
  return { pdf, lines };
}

test('obtiene la ubicacion estructurada del mapa y deja vacios los datos no disponibles', () => {
  assert.deepEqual(locationFromGeocoding({
    postcode: ' C1234 ', city: 'Buenos Aires', neighbourhood: 'Recoleta', suburb: 'Otro barrio',
  }), { postalCode: 'C1234', locality: 'Buenos Aires', neighborhood: 'Recoleta' });
  assert.deepEqual(locationFromGeocoding({ town: 'Temperley', suburb: 'Centro' }), {
    postalCode: null, locality: 'Temperley', neighborhood: 'Centro',
  });
  assert.deepEqual(locationFromGeocoding(), { postalCode: null, locality: null, neighborhood: null });
});

test('la plantilla borra los campos de la propia imagen sin quitar el QR, rotulos ni referencia', async () => {
  const source = await PDFDocument.create();
  const first = source.addPage([283.4646, 404.0428]);
  const pixels = new Uint8Array(1206 * 1719 * 3);
  const mark = (x: number, y: number) => (y * 1206 + x) * 3;
  const image = source.context.flateStream(pixels, {
    Type: 'XObject', Subtype: 'Image', Width: 1206, Height: 1719, BitsPerComponent: 8, ColorSpace: 'DeviceRGB',
  });
  const name = PDFName.of('fzImg0');
  first.node.setXObject(name, source.context.register(image));
  source.addPage([100, 100]);

  const template = await prepareDeliveryLabelTemplate(new Uint8Array(await source.save()).buffer);
  const doc = await PDFDocument.load(template);
  assert.equal(doc.getPageCount(), 1);
  assert.deepEqual(doc.getPage(0).getSize(), first.getSize());
  const clean = doc.getPage(0).node.normalizedEntries().XObject.lookup(name);
  assert.ok(clean instanceof PDFRawStream);
  const decoded = decodePDFRawStream(clean).decode();
  for (const [x, y] of [[250, 100], [200, 150], [240, 200], [850, 200], [875, 380],
    [890, 615], [895, 682], [895, 810], [420, 1150], [100, 1435], [620, 1560]]) {
    assert.equal(decoded[mark(x, y)], 255, `Campo eliminado: ${x}, ${y}`);
  }
  for (const [x, y] of [[80, 80], [250, 55], [300, 290], [210, 385], [410, 720],
    [400, 1030], [235, 1150], [280, 1285], [10, 1450]]) {
    assert.equal(decoded[mark(x, y)], 0, `Elemento conservado: ${x}, ${y}`);
  }
});

test('imprime direccion, ubicacion del mapa, numero aleatorio y fecha local en la etiqueta', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const address = 'Calle del Parque 123, edificio Norte, departamento 456, entrada por la segunda puerta del patio';
  const instant = new Date('2027-01-01T01:30:00Z');
  const { pdf, lines } = await labelLines(await buildDeliveryLabelPdf(await blank.save(), address, {
    postalCode: 'C1234', locality: 'Buenos Aires', neighborhood: 'Recoleta',
  }, instant));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const cities = lines.filter(({ text }) => text === 'Buenos Aires');
  assert.equal(cities.length, 2);
  assert.ok(cities.some(({ y }) => y > 347) && cities.some(({ x, y }) => x > 145 && y > 180 && y < 300));
  assert.ok(lines.some(({ text, y }) => text === 'CP: C1234' && y > 260 && y < 290));
  assert.equal(lines.filter(({ text }) => text === 'Recoleta').length, 2);
  assert.ok(lines.some(({ text, y }) => text === 'Barrio:' && y > 55 && y < 80));
  assert.ok(lines.some(({ text, y }) => text === '31/12/2026' && y > 305 && y < 320));
  const saleNumbers = lines.filter(({ text }) => text.startsWith('Venta: '));
  assert.equal(saleNumbers.length, 1);
  assert.match(saleNumbers[0].text, /^Venta: [1-9]\d{7}$/);
  assert.equal(saleNumbers[0].x, 45.8);
  assert.equal(saleNumbers[0].y, 352);
  assert.ok(cities.some(({ x, y }) => x === 145 && y === 352));
  assert.ok(lines.some(({ text, y }) => text === 'Destinatario:' && y === 38));
  const recipients = lines.filter(({ x, y }) => x === 80 && y === 38);
  assert.equal(recipients.length, 1);
  assert.match(recipients[0].text, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  const streetLines = lines.filter(({ text, y }) => y !== 38 &&
    !['Buenos Aires', 'Recoleta', 'Barrio:', 'CP: C1234', '31/12/2026'].includes(text) && !text.startsWith('Venta: '));
  streetLines.forEach(({ size, x, text }) => {
    assert.ok(x + font.widthOfTextAtSize(text, size) <= 271);
  });
  for (const [bottom, top] of [[360, 386], [108, 138]]) {
    const street = streetLines.filter(({ y }) => y >= bottom && y < top);
    assert.ok(street.length > 1);
    assert.equal(street.map(({ text }) => text).join(' '), address);
  }
});

test('omite los datos de ubicacion que no se guardaron, sin inventarlos', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const { lines } = await labelLines(await buildDeliveryLabelPdf(await blank.save(), 'Calle de prueba 123'));
  assert.ok(lines.some(({ text }) => /^Venta: [1-9]\d{7}$/.test(text)));
  assert.ok(lines.some(({ text }) => text === 'Destinatario:'));
  assert.ok(!lines.some(({ text }) => text.startsWith('CP:') || text === 'Barrio:' || text === 'Capital Federal'));
});

test('no descarga una etiqueta vacia, ilegible o con caracteres sustituidos', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const template = await blank.save();
  await assert.rejects(buildDeliveryLabelPdf(template, '  '), /obligatorio/);
  await assert.rejects(buildDeliveryLabelPdf(template, 'Calle '.repeat(80)), /no cabe/);
  await assert.rejects(buildDeliveryLabelPdf(template, 'Calle \u{1F3E0}'), /caracteres/);
});
