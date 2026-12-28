/**
 * Zamieniam samodzielny długi myślnik na Brak danych, a myślniki w tekście na zwykły znak minus; tablice przetwarzam rekurencyjnie.
 * @param value tekst, tablica albo inna wartość typu T; obiektów nie przeglądam rekurencyjnie
 * @returns znormalizowany tekst lub nowa tablica; pozostałe wartości zwracam bez zmiany
 */
export function displayText<T>(value: T): T {
  if (typeof value === 'string') {
    return (
      value.trim() === '\u2014' || value.trim() === '\u2013'
        ? 'Brak danych'
        : value.replace(/[\u2013\u2014]/g, '-')
    ) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => displayText(item)) as T;
  }
  return value;
}
