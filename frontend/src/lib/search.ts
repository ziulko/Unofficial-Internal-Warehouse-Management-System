/**
 * Sprawdzam obecność wszystkich słów zapytania w tekście, bez rozróżniania wielkości liter.
 * @param query słowa wyszukiwania oddzielone białymi znakami
 * @param value przeszukiwany tekst z nazwą, SKU lub danymi dokumentu
 * @returns true, gdy każde słowo występuje jako fragment tekstu; puste zapytanie pasuje zawsze
 */
export function matchesSearch(query: string, value: string): boolean {
  const normalizedValue = value.toLocaleLowerCase('pl');
  return query
    .trim()
    .toLocaleLowerCase('pl')
    .split(/\s+/)
    .every((token) => normalizedValue.includes(token));
}
