import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';

import { buildDeliveryLabelPdf } from '../src/lib/delivery-label-pdf';
import { prepareDeliveryLabelTemplate } from '../src/lib/delivery-label-template';

test('la plantilla conserva solo la primera pagina y borra la direccion de la imagen, no solo de la vista', async () => {
  const source = await PDFDocument.create();
  const first = source.addPage([283.4646, 404.0428]);
  const pixels = new Uint8Array(1206 * 1719 * 3).fill(255);
  const mark = (x: number, y: number) => (y * 1206 + x) * 3;
  for (const x of [235, 280, 420]) pixels[mark(x, 1150)] = 0;
  pixels[mark(280, 1285)] = 0;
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
  assert.equal(decoded[mark(235, 1150)], 0);
  assert.equal(decoded[mark(280, 1285)], 0);
  assert.equal(decoded[mark(280, 1150)], 255);
  assert.equal(decoded[mark(420, 1150)], 255);
});

test('imprime la direccion corregida completa, en varias lineas y sin invadir la referencia', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const address = 'Calle del Parque 123, edificio Norte, departamento 456, entrada por la segunda puerta del patio';
  const pdf = await PDFDocument.load(await buildDeliveryLabelPdf(await blank.save(), address));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const content = pdf.getPage(0).node.Contents();
  assert.ok(content instanceof PDFArray);
  const ops = content.asArray().map((ref) => {
    const stream = pdf.context.lookup(ref);
    assert.ok(stream instanceof PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii');
  }).join('\n');
  const lines = [...ops.matchAll(/\/Helvetica-\d+ ([\d.]+) Tf\s+\d+ TL\s+1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+<([0-9A-F]+)> Tj/g)];
  assert.ok(lines.length > 1);
  const printed = lines.map(([, size, x, y, hex]) => {
    const text = Buffer.from(hex, 'hex').toString('latin1');
    assert.ok(Number(x) + font.widthOfTextAtSize(text, Number(size)) <= 271);
    assert.ok(Number(y) > 107 && Number(y) < 135);
    return text;
  });
  assert.equal(printed.join(' '), address);
});

test('no descarga una etiqueta vacia, ilegible o con caracteres sustituidos', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([283.4646, 404.0428]);
  const template = await blank.save();
  await assert.rejects(buildDeliveryLabelPdf(template, '  '), /obligatorio/);
  await assert.rejects(buildDeliveryLabelPdf(template, 'Calle '.repeat(80)), /no cabe/);
  await assert.rejects(buildDeliveryLabelPdf(template, 'Calle \u{1F3E0}'), /caracteres/);
});
