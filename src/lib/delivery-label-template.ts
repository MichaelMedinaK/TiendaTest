import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PDFRef } from 'pdf-lib';

// Rectangulos en pixeles de la primera pagina (1206 x 1719), con origen arriba a la izquierda.
const FIELDS_TO_CLEAR = [
  [184, 77, 1152, 230],    // Calle superior, localidad, venta y envio.
  [618, 344, 1148, 417],   // Fecha a la derecha de "Entrega:".
  [627, 460, 1152, 968],   // CP, ciudad y barrio junto al QR.
  [258, 1136, 1152, 1195], // Direccion inferior, conservando el rotulo.
  [66, 1380, 1164, 1630],  // Barrio y destinatario, incluidos sus rotulos.
] as const;

/** Sirve tanto para el PDF original como para la plantilla anterior de una sola pagina.
 * Se borran los pixeles de la imagen, no se ocultan bajo texto o rectangulos superpuestos. */
export async function prepareDeliveryLabelTemplate(source: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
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
  for (const [left, top, right, bottom] of FIELDS_TO_CLEAR) {
    for (let y = top; y < bottom; y++) {
      pixels.fill(255, (1206 * y + left) * 3, (1206 * y + right) * 3);
    }
  }
  const clean = template.context.flateStream(pixels, {
    Type: 'XObject', Subtype: 'Image', Width: 1206, Height: 1719, BitsPerComponent: 8,
    ColorSpace: image.dict.get(PDFName.of('ColorSpace')),
  });
  template.context.assign(ref, clean);
  return template.save();
}
