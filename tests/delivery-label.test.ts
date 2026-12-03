import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';

import { buildDeliveryLabelPdf } from '../src/lib/delivery-label-pdf';
import { prepareDeliveryLabelTemplate } from '../src/lib/delivery-label-template';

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

test('imprime la direccion guardada completa en las dos cajas, Capital Federal y la fecha local de descarga', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const address = 'Calle del Parque 123, edificio Norte, departamento 456, entrada por la segunda puerta del patio';
  const instant = new Date('2027-01-01T01:30:00Z');
  const pdf = await PDFDocument.load(await buildDeliveryLabelPdf(await blank.save(), address, instant));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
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
  const cities = lines.filter(({ text }) => text === 'Capital Federal');
  assert.equal(cities.length, 2);
  assert.ok(cities.some(({ y }) => y > 347) && cities.some(({ x, y }) => x > 145 && y > 180 && y < 300));
  assert.ok(lines.some(({ text, y }) => text === '31/12/2026' && y > 305 && y < 320));
  const streetLines = lines.filter(({ text }) => text !== 'Capital Federal' && text !== '31/12/2026');
  streetLines.forEach(({ size, x, text }) => {
    assert.ok(x + font.widthOfTextAtSize(text, size) <= 271);
  });
  for (const [bottom, top] of [[360, 386], [108, 138]]) {
    const street = streetLines.filter(({ y }) => y >= bottom && y < top);
    assert.ok(street.length > 1);
    assert.equal(street.map(({ text }) => text).join(' '), address);
  }
});

test('no descarga una etiqueta vacia, ilegible o con caracteres sustituidos', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const template = await blank.save();
  await assert.rejects(buildDeliveryLabelPdf(template, '  '), /obligatorio/);
  await assert.rejects(buildDeliveryLabelPdf(template, 'Calle '.repeat(80)), /no cabe/);
  await assert.rejects(buildDeliveryLabelPdf(template, 'Calle \u{1F3E0}'), /caracteres/);
});
