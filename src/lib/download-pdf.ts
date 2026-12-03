export function downloadPdf(filename: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Se libera despues para no cortar la descarga en navegadores que la inician de forma asincrona.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
