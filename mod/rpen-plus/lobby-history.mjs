export const HISTORY_LIMIT = 500;
export const ROOM_CACHE_LIMIT = 8;
export function messageTime(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
  return Number.isFinite(n) && Number.isFinite(new Date(n).getTime()) ? n : null;
}
export function formatLobbyDate(value) {
  const n = messageTime(value);
  return n === null ? '时间未知' : new Date(n).toLocaleString([], { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}
export function mergeLobbyHistory(history, messages, roomId, direction = 'latest', limit = HISTORY_LIMIT) {
  const map = new Map(history.map(m => [String(m.id), m]));
  let changed = false;
  for (const m of messages) {
    if (!m || String(m.roomId) !== String(roomId) || !(typeof m.id === 'string' && m.id || typeof m.id === 'number' && Number.isFinite(m.id)) || map.has(String(m.id))) continue;
    map.set(String(m.id), { ...m, id: String(m.id), roomId: String(roomId) }); changed = true;
  }
  if (!changed) return history;
  const rows = [...map.values()].sort((a, b) => (messageTime(a.createdAt) ?? 0) - (messageTime(b.createdAt) ?? 0) || String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));
  return direction === 'older' ? rows.slice(0, limit) : rows.slice(-limit);
}
export function boundRoomCache(cache, activeId, max = ROOM_CACHE_LIMIT) {
  if (cache.has(activeId)) { const value = cache.get(activeId); cache.delete(activeId); cache.set(activeId, value); }
  while (cache.size > max) cache.delete(cache.keys().next().value);
}
export function captureLobbyAnchor(log) {
  const top = log.scrollTop || 0;
  const relativeTop = n => n.getBoundingClientRect && log.getBoundingClientRect ? n.getBoundingClientRect().top - log.getBoundingClientRect().top + top : n.offsetTop;
  const row = [...(log.children ?? [])].find(n => n.getAttribute?.('data-message-id') && (relativeTop(n) ?? 0) + (n.offsetHeight ?? 0) >= top);
  return { id: row?.getAttribute('data-message-id'), delta: row ? top - relativeTop(row) : 0, top };
}
export function restoreLobbyAnchor(log, anchor) {
  const row = anchor.id && [...(log.children ?? [])].find(n => n.getAttribute?.('data-message-id') === anchor.id);
  const position = row && row.getBoundingClientRect && log.getBoundingClientRect ? row.getBoundingClientRect().top - log.getBoundingClientRect().top + (log.scrollTop || 0) : row?.offsetTop;
  log.scrollTop = row ? position + anchor.delta : anchor.top;
}
