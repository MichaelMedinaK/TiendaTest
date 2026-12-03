import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PDFRef } from 'pdf-lib';

/** La primera pagina del modelo es una unica imagen RGB. Se quitan los pixeles originales,
 * no se tapa la direccion con un rectangulo que se podria retirar despues. */
export async function prepareDeliveryLabelTemplate(source: ArrayBuffer): Promise<Uint8Array> {
  const original = await PDFDocument.load(source, { updateMetadata: false });
  const template = await PDFDocument.create({ updateMetadata: false });
  const [page] = await template.copyPages(original, [0]);
  template.addPage(page);

  const ref = page.node.normalizedEntries().XObject.get(PDFName.of('fzImg0'));
  const image = template.context.lookup(ref);
  if (!(ref instanceof PDFRef) || !(image instanceof PDFRawStream) ||
      String(image.dict.get(PDFName.of('Width'))) !== '1206' || String(image.dict.get(PDFName.of('Height'))) !== '1719') {
    throw new Error('Selecciona el PDF original etiquetas_20-Nov.pdf');
  }

  const pixels = decodePDFRawStream(image).decode();
  if (pixels.length !== 1206 * 1719 * 3) throw new Error('La imagen de la etiqueta no tiene el formato esperado');
  for (let y = 1136; y < 1195; y++) {
    pixels.fill(255, (1206 * y + 258) * 3, (1206 * y + 1152) * 3);
  }
  const clean = template.context.flateStream(pixels, {
    Type: 'XObject', Subtype: 'Image', Width: 1206, Height: 1719, BitsPerComponent: 8,
    ColorSpace: image.dict.get(PDFName.of('ColorSpace')),
  });
  template.context.assign(ref, clean);
  return template.save();
}
