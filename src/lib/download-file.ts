/** Descarga un archivo generado en el servidor (PDF, Excel...) desde el navegador. */
export function downloadFile(filename: string, bytes: Uint8Array, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Se libera despues para no cortar la descarga en navegadores que la inician de forma asincrona.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
