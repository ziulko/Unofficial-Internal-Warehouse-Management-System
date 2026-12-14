export function displayText<T>(value: T): T {
  if (typeof value === 'string') {
    return (value.trim() === '\u2014' || value.trim() === '\u2013'
      ? 'Brak danych'
      : value.replace(/[\u2013\u2014]/g, '-')) as T;
  }
  if (Array.isArray(value)) return value.map(item => displayText(item)) as T;
  return value;
}
