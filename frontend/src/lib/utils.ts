import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Łączę klasy CSS i rozstrzygam kolidujące klasy narzędziowe.
 * @param inputs klasy CSS do połączenia
 * @returns połączony zestaw klas CSS bez rozstrzygniętych konfliktów
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
