export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Todas las palabras escritas deben aparecer en alguno de los textos, sin distinguir mayusculas ni tildes. */
export function matchesSearch(query: string, ...texts: (string | null | undefined)[]): boolean {
  const tokens = normalizeText(query.trim()).split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return true;
  }

  const haystack = normalizeText(texts.filter(Boolean).join(' '));
  return tokens.every((token) => haystack.includes(token));
}
