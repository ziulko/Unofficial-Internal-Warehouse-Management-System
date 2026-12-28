/**
 * Buduję widok ikon interfejsu i wiążę jego dane z obsługą dostępnych akcji.
 * Dane wejściowe: pola name, className.
 * @returns elementy React składające się na opisany widok
 */
export function Icon({ name, className = '' }: { name: string; className?: string }) {
  const paths: Record<string, string> = {
    refresh: 'M20 7a9 9 0 0 0-15-2L2 8m0-5v5h5M4 17a9 9 0 0 0 15 2l3-3m0 5v-5h-5',
    search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    mail: 'M3 5h18v14H3zM3 5l9 8 9-8',
    alert: 'M12 3 2 21h20L12 3zM12 9v5M12 17v.1',
    'arrow-left': 'M20 12H4m6-6-6 6 6 6',
    'arrow-right': 'M4 12h16m-6-6 6 6-6 6',
    history: 'M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
    user: 'M20 21v-2a7 7 0 0 0-14 0v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
    users:
      'M16 21v-2a5 5 0 0 0-10 0v2M11 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M21 21v-2a5 5 0 0 0-3-4.6M17 3.2a4 4 0 0 1 0 7.6',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    warehouse: 'M3 21V7l9-4 9 4v14M3 9h18M8 21v-8h8v8M3 21h18',
    chat: 'M21 11a8 8 0 0 1-8 8H7l-4 3V11a9 9 0 0 1 18 0M7 10h10M7 14h7',
    calendar: 'M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2M7 2v4M17 2v4M3 10h18M7 14h3M14 14h3',
    invoice: 'M6 3h9l4 4v14H5V3zM14 3v5h5M8 12h8M8 16h8',
    settings:
      'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v3',
    logout: 'M9 4H3v16h6M13 7l5 5-5 5M8 12h13',
    chevron: 'm6 9 6 6 6-6',
    pin: 'M8 3h8l-1 7 3 3H6l3-3zM12 13v8',
  };
  return (
    <svg
      className={className}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] || paths.grid} />
    </svg>
  );
}
