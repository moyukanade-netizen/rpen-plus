const KEY = 'rpen-plus-lobby-window-v1';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = value => typeof value === 'number' && Number.isFinite(value);
export function installLobbyWindow({ toggle, panel, storage, window: win = globalThis.window }) {
  if (!win?.addEventListener || !toggle?.getBoundingClientRect || !panel?.ownerDocument?.createElement) return () => {};
  const cleanups = [], handles = [], originals = new Map();
  let disposed = false, floating = true, gesture = null, suppressClick = false, position = null, size = null;
  const restore = element => { for (const [key, value] of originals.get(element) ?? []) element.style[key] = value; };
  const view = () => ({ width: Math.max(16, win.innerWidth || 16), height: Math.max(16, win.innerHeight || 16) });
  const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); cleanups.push(() => target.removeEventListener(type, fn, options)); };
  const style = (element, values) => {
    if (!originals.has(element)) originals.set(element, new Map());
    const saved = originals.get(element);
    for (const [key, value] of Object.entries(values)) { if (!saved.has(key)) saved.set(key, element.style[key] ?? ''); element.style[key] = value; }
  };
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || '{}');
    if (finite(saved?.xRatio) && finite(saved?.yRatio)) position = { xRatio: clamp(saved.xRatio, 0, 1), yRatio: clamp(saved.yRatio, 0, 1) };
    if (finite(saved?.width) && saved.width > 0 && finite(saved?.height) && saved.height > 0) size = { width: saved.width, height: saved.height };
  } catch {}
  const save = () => { try { storage?.setItem(KEY, JSON.stringify({ ...position, ...size })); } catch {} };
  const buttonBounds = () => {
    const viewport = view(), rect = toggle.getBoundingClientRect();
    return { rect, maxX: Math.max(8, viewport.width - rect.width - 8), maxY: Math.max(8, viewport.height - rect.height - 8) };
  };
  const placeButton = () => {
    if (!floating) return;
    const { rect, maxX, maxY } = buttonBounds();
    if (!rect.width || !rect.height) return;
    if (!position) position = { xRatio: maxX > 8 ? clamp((rect.left - 8) / (maxX - 8), 0, 1) : 0, yRatio: maxY > 8 ? clamp((rect.top - 8) / (maxY - 8), 0, 1) : 0 };
    style(toggle, { left: `${8 + position.xRatio * (maxX - 8)}px`, top: `${8 + position.yRatio * (maxY - 8)}px`, right: 'auto', bottom: 'auto' });
  };
  const setSize = (width, height, anchor) => {
    const viewport = view(), maxWidth = viewport.width - 16, maxHeight = viewport.height - 16;
    const left = anchor ? clamp(anchor.left, 8, Math.max(8, viewport.width - Math.min(420, maxWidth) - 8)) : 8;
    const top = anchor ? clamp(anchor.top, 8, Math.max(8, viewport.height - Math.min(420, maxHeight) - 8)) : 8;
    size = { width: clamp(width, Math.min(420, maxWidth), anchor ? viewport.width - left - 8 : maxWidth), height: clamp(height, Math.min(420, maxHeight), anchor ? viewport.height - top - 8 : maxHeight) };
    style(panel, { width: `${size.width}px`, height: `${size.height}px`, minWidth: `${Math.min(420, maxWidth)}px`, minHeight: `${Math.min(420, maxHeight)}px`, maxWidth: `${maxWidth}px`, maxHeight: `${maxHeight}px` });
    if (anchor) style(panel, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
  };
  const fit = () => {
    if (disposed) return;
    placeButton();
    setSize(size?.width ?? 900, size?.height ?? 700, panel.hidden ? null : panel.getBoundingClientRect());
  };
  const stop = event => event.stopPropagation();
  const endGesture = (cancelled = false) => {
    const current = gesture; gesture = null;
    try { current.target.releasePointerCapture?.(current.id); } catch {}
    if (current.kind === 'toggle') {
      suppressClick = current.moved || cancelled;
      toggle.setAttribute('data-dragging', 'false');
    }
    if (cancelled) {
      position = current.position; size = current.size;
      if (current.kind === 'toggle') placeButton();
      else setSize(size.width, size.height, current.rect);
    } else if (current.moved) save();
  };
  const finish = (event, cancelled = false) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    event.stopPropagation();
    endGesture(cancelled);
  };
  const move = event => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    event.stopPropagation();
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) <= 5) return;
      if (gesture.kind === 'toggle') toggle.setAttribute('data-dragging', 'true');
      gesture.moved = true;
    }
    event.preventDefault();
    if (gesture.kind === 'toggle') {
      const { maxX, maxY } = buttonBounds();
      position = { xRatio: maxX > 8 ? (clamp(gesture.rect.left + dx, 8, maxX) - 8) / (maxX - 8) : 0, yRatio: maxY > 8 ? (clamp(gesture.rect.top + dy, 8, maxY) - 8) / (maxY - 8) : 0 };
      placeButton();
    } else setSize(gesture.rect.width + (gesture.kind.includes('e') ? dx : 0), gesture.rect.height + (gesture.kind.includes('s') ? dy : 0), gesture.rect);
  };
  const begin = (event, target, kind) => {
    event.stopPropagation();
    if (kind === 'toggle') {
      if (event.isPrimary !== false && (event.button == null || event.button === 0)) suppressClick = false;
      if (!floating) return;
    }
    if (gesture || event.isPrimary === false || event.button != null && event.button !== 0) return;
    const rect = target === toggle ? toggle.getBoundingClientRect() : panel.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    gesture = { id: event.pointerId, target, kind, x: event.clientX, y: event.clientY, rect, moved: false, position: { ...position }, size: { ...size } };
    if (kind !== 'toggle') event.preventDefault();
    try { target.setPointerCapture?.(event.pointerId); } catch {}
  };
  style(toggle, { touchAction: 'none' });
  on(toggle, 'pointerdown', event => begin(event, toggle, 'toggle'));
  on(toggle, 'click', event => {
    const pointerClick = event.detail > 0 || Boolean(event.pointerType);
    if (suppressClick && pointerClick) { suppressClick = false; event.preventDefault(); event.stopImmediatePropagation(); }
    else if (!pointerClick) suppressClick = false;
  }, true);
  for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'dblclick', 'contextmenu']) on(toggle, type, stop);
  on(toggle, 'lostpointercapture', event => finish(event, true));
  for (const kind of ['e', 's', 'se']) {
    const handle = panel.ownerDocument.createElement('button'); handle.type = 'button';
    handle.className = `lobby-resize-handle lobby-resize-${kind}`; handle.setAttribute('data-resize', kind);
    handle.setAttribute('aria-label', kind === 'e' ? '调整大厅宽度' : kind === 's' ? '调整大厅高度' : '调整大厅宽度和高度');
    const values = { position: 'absolute', zIndex: '2', touchAction: 'none', cursor: `${kind}-resize`, padding: '0', minHeight: '0', minWidth: '0', margin: '0', right: '0', bottom: '0', width: kind === 's' ? 'calc(100% - 24px)' : kind === 'se' ? '24px' : '10px', height: kind === 'e' ? 'calc(100% - 24px)' : kind === 'se' ? '24px' : '10px' };
    for (const [key, value] of Object.entries(values)) {
      if (handle.style.setProperty) handle.style.setProperty(key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), value, 'important');
      else handle.style[key] = value;
    }
    panel.append(handle); handles.push(handle);
    on(handle, 'pointerdown', event => begin(event, handle, kind));
    on(handle, 'keydown', event => {
      event.stopPropagation();
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!delta) return;
      event.preventDefault(); const rect = panel.getBoundingClientRect(), step = event.shiftKey ? 40 : 10;
      if (!rect.width || !rect.height) return;
      setSize(rect.width + (kind.includes('e') ? delta[0] * step : 0), rect.height + (kind.includes('s') ? delta[1] * step : 0), rect); save();
    });
    for (const type of ['click', 'keyup', 'mousedown', 'mouseup']) on(handle, type, event => { event.stopPropagation(); if (type === 'click') event.preventDefault(); });
  }
  on(win, 'pointermove', move, true);
  on(win, 'pointerup', event => finish(event), true);
  on(win, 'pointercancel', event => finish(event, true), true);
  on(win, 'resize', fit);
  let observer, visibility;
  if (win.ResizeObserver) { observer = new win.ResizeObserver(placeButton); observer.observe(toggle); }
  if (win.MutationObserver) { visibility = new win.MutationObserver(() => { if (!panel.hidden) fit(); }); visibility.observe(panel, { attributes: true, attributeFilter: ['hidden'] }); }
  fit();
  function dispose() {
    if (disposed) return; disposed = true;
    if (gesture) endGesture(true);
    for (const cleanup of cleanups) cleanup();
    observer?.disconnect(); visibility?.disconnect(); for (const handle of handles) handle.remove();
    for (const element of originals.keys()) restore(element);
    toggle.removeAttribute?.('data-dragging');
  }
  dispose.setFloating = enabled => {
    if (disposed || floating === enabled) return;
    floating = enabled;
    if (!floating) {
      if (gesture?.kind === 'toggle') endGesture(true);
      restore(toggle);
    } else {
      style(toggle, { touchAction: 'none' });
      placeButton();
    }
  };
  return dispose;
}
