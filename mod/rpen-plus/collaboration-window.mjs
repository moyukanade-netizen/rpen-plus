export const COLLABORATION_WINDOW_KEY = 'rpen-plus-collaboration-window-v1';
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
// This window intentionally does not share the lobby toggle's geometry or storage.
export function installCollaborationWindow({ panel, header, storage, window: win = globalThis.window, blocked = () => false }) {
  if (!win?.addEventListener || !panel?.getBoundingClientRect) return () => {};
  const cleanups = [], handles = [], original = new Map();
  let disposed = false, gesture = null, geometry = { left: 80, top: 80, width: 520, height: 540 };
  try { const saved = JSON.parse(storage?.getItem(COLLABORATION_WINDOW_KEY) || '{}'); for (const key of Object.keys(geometry)) if (Number.isFinite(saved[key])) geometry[key] = saved[key]; } catch {}
  const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); cleanups.push(() => target.removeEventListener(type, fn, options)); };
  const apply = () => {
    const w = Math.max(16, win.innerWidth || 800), h = Math.max(16, win.innerHeight || 600);
    geometry.width = clamp(geometry.width, Math.min(320, w - 16), w - 16); geometry.height = clamp(geometry.height, Math.min(240, h - 16), h - 16);
    geometry.left = clamp(geometry.left, 8, Math.max(8, w - geometry.width - 8)); geometry.top = clamp(geometry.top, 8, Math.max(8, h - geometry.height - 8));
    for (const [key, value] of Object.entries({ left: geometry.left + 'px', top: geometry.top + 'px', width: geometry.width + 'px', height: geometry.height + 'px', right: 'auto', bottom: 'auto' })) { if (!original.has(key)) original.set(key, panel.style[key] ?? ''); panel.style[key] = value; }
  };
  const save = () => { try { storage?.setItem(COLLABORATION_WINDOW_KEY, JSON.stringify(geometry)); } catch {} };
  const finish = (event, cancel = false) => { if (!gesture || event.pointerId !== gesture.id) return; const g = gesture; gesture = null; try { g.target.releasePointerCapture?.(g.id); } catch {} if (cancel) { geometry = g.before; apply(); } else save(); event.stopPropagation(); };
  const begin = (event, target, kind) => {
    if (disposed || blocked() || gesture || event.isPrimary === false || event.button != null && event.button !== 0 || kind === 'move' && event.target.closest?.('button,input,select,a,summary')) return;
    gesture = { id: event.pointerId, target, kind, x: event.clientX, y: event.clientY, before: { ...geometry } };
    try { target.setPointerCapture?.(event.pointerId); } catch {} event.preventDefault(); event.stopPropagation();
  };
  const cancelGesture = () => { if (gesture) finish({ pointerId: gesture.id, stopPropagation() {} }, true); };
  on(header, 'pointerdown', event => begin(event, header, 'move'));
  on(header, 'lostpointercapture', cancelGesture);
  on(win, 'blur', cancelGesture);
  on(panel, 'keydown', event => { if (event.key === 'Escape' && gesture) { cancelGesture(); event.preventDefault(); event.stopPropagation(); } });
  let visibility;
  if (win.MutationObserver) { visibility = new win.MutationObserver(() => { if (panel.hidden) cancelGesture(); }); visibility.observe(panel, { attributes: true, attributeFilter: ['hidden'] }); }
  on(win, 'pointermove', event => { if (!gesture || event.pointerId !== gesture.id) return; const g = gesture, dx = event.clientX - g.x, dy = event.clientY - g.y; geometry = { ...g.before }; if (g.kind === 'move') { geometry.left += dx; geometry.top += dy; } else { if (g.kind.includes('e')) geometry.width += dx; if (g.kind.includes('s')) geometry.height += dy; } apply(); event.preventDefault(); event.stopPropagation(); }, true);
  on(win, 'pointerup', event => finish(event), true); on(win, 'pointercancel', event => finish(event, true), true);
  for (const kind of ['e', 's', 'se']) {
    const handle = panel.ownerDocument.createElement('button'); handle.type = 'button'; handle.className = `lobby-resize-handle lobby-resize-${kind}`; handle.setAttribute('data-resize', kind); handle.setAttribute('aria-label', '调整协作窗口' + (kind === 'e' ? '宽度' : kind === 's' ? '高度' : '宽度和高度'));
    Object.assign(handle.style, { position: 'absolute', zIndex: '2', touchAction: 'none', cursor: kind + '-resize', right: '0', bottom: '0', width: kind === 's' ? 'calc(100% - 24px)' : kind === 'se' ? '24px' : '10px', height: kind === 'e' ? 'calc(100% - 24px)' : kind === 'se' ? '24px' : '10px', minWidth: '0', minHeight: '0', padding: '0' });
    panel.append(handle); handles.push(handle); on(handle, 'pointerdown', event => begin(event, handle, kind)); on(handle, 'lostpointercapture', cancelGesture);
    on(handle, 'keydown', event => { const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]; if (!delta || blocked()) return; event.preventDefault(); event.stopPropagation(); const step = event.shiftKey ? 40 : 10; if (kind.includes('e')) geometry.width += delta[0] * step; if (kind.includes('s')) geometry.height += delta[1] * step; apply(); save(); });
  }
  on(win, 'resize', apply); apply();
  return () => { if (disposed) return; disposed = true; if (gesture) { try { gesture.target.releasePointerCapture?.(gesture.id); } catch {} gesture = null; } visibility?.disconnect(); for (const fn of cleanups) fn(); for (const handle of handles) handle.remove(); for (const [key, value] of original) panel.style[key] = value; };
}
