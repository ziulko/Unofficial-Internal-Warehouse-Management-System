export type Id = 'notifications' | 'warehouse' | 'messages' | 'calendar';
export interface Tile {
  id: Id;
  width: number;
  visible: boolean;
}
export interface Layout {
  tiles: Tile[];
  version?: string;
}
export const labels: Record<Id, string> = {
  notifications: 'Powiadomienia',
  warehouse: 'Stan magazynu',
  messages: 'Wiadomości',
  calendar: 'Kalendarz',
};
export const icons: Record<Id, string> = {
  notifications: 'bell',
  warehouse: 'warehouse',
  messages: 'chat',
  calendar: 'calendar',
};
export const defaults: Tile[] = (
  ['notifications', 'warehouse', 'messages', 'calendar'] as Id[]
).map((id) => ({ id, width: 1, visible: true }));
