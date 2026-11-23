// All geometry stays in host world coordinates: rendering and picking share this offset.
export const MULTI_LINE_PAN_THRESHOLD = 5;
export function multiLinePanBounds(viewport, total) {
  const width = Math.max(0, Number(viewport) || 0), content = Math.max(0, Number(total) || 0);
  return { min: -width / 2, max: Math.max(0, content - width) + width / 2, center: (content - width) / 2 };
}
const clamp = (value, bounds) => Math.max(bounds.min, Math.min(bounds.max, Number(value) || 0));
const modified = event => event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
export function installMultiLinePan(api, settings) {
  const editor = api.editor, timeline = editor?.timeline, doc = globalThis.document;
  if (!timeline || typeof timeline.multiLineViewportOffset !== 'function' || !api.patch || !api.hook) throw Error('多线平移需要宿主时间轴与输入接口');
  const cleanups = [], controls = [], originalScroll = structuredClone(timeline.multiLineScroll);
  let disposed = false, pending = null, swallow = null, enabledBefore = false, replaying = false;
  const session = () => timeline.getSession();
  const enabled = () => !disposed && settings.get('multi-line-pan') && !editor.home && editor.hasDocument !== false;
  const active = area => enabled() && session()?.multiLineActive && session().multiLineMode === area && timeline.panelCount(area) >= 2;
  const canvasFor = area => area === 'events' ? timeline.eventsCanvas : timeline.notesCanvas;
  const areaFor = target => target === timeline.notesCanvas ? 'notes' : target === timeline.eventsCanvas ? 'events' : null;
  const bounds = (width, area) => multiLinePanBounds(width, timeline.panelCount(area) * timeline.panelWidth(width, area) + Math.max(0, timeline.panelCount(area) - 1) * timeline.panelGap(width, area));
  const changed = () => { timeline.changed?.(); editor.invalidate?.(); };
  // Only the host's existing shared scrollbar is extended; leave all other inputs alone.
  const scrollMinimums = new Map();
  const rememberMinimum = element => {
    if (!scrollMinimums.has(element)) scrollMinimums.set(element, { descriptor: Object.getOwnPropertyDescriptor(element, 'min'), attribute: element.getAttribute?.('min'), value: element.min });
  };
  const restoreMinimum = element => {
    const saved = scrollMinimums.get(element); if (!saved) return;
    if (element.setAttribute && saved.attribute !== undefined) {
      if (saved.attribute === null) element.removeAttribute('min'); else element.setAttribute('min', saved.attribute);
      if (saved.descriptor) Object.defineProperty(element, 'min', saved.descriptor);
    } else if (saved.descriptor) Object.defineProperty(element, 'min', saved.descriptor);
    else if (saved.value === undefined) delete element.min; else element.min = saved.value;
    scrollMinimums.delete(element);
  };
  const syncChrome = () => {
    const area = session()?.multiLineMode || 'notes';
    timeline.syncMultiLineChrome?.(area, canvasFor(area).clientWidth);
  };
  if (typeof timeline.syncMultiLineChrome === 'function') cleanups.push(api.patch(timeline, 'syncMultiLineChrome', original => function(area, width) {
    const owner = !session()?.multiLineActive || session()?.multiLineMode === area;
    const element = this.multiLineScrollElement;
    if (owner && !active(area)) restoreMinimum(element);
    try { return original.call(this, area, width); }
    finally {
      if (owner && active(area) && element) {
        rememberMinimum(element);
        const range = bounds(width, area);
        element.min = String(range.min); element.max = String(range.max);
        element.value = String(this.multiLineViewportOffset(width, area));
      }
    }
  }));
  const setOffset = (area, value) => {
    if (typeof timeline.multiLineScroll !== 'object' || !timeline.multiLineScroll) timeline.multiLineScroll = { notes: Number(timeline.multiLineScroll) || 0, events: Number(timeline.multiLineScroll) || 0 };
    timeline.multiLineScroll[area] = clamp(value, bounds(canvasFor(area).clientWidth, area));
    syncChrome(); changed();
  };
  cleanups.push(api.patch(timeline, 'multiLineViewportOffset', original => function(width, area = 'notes') {
    // Both surfaces may render while only one is the active multi-line mode.
    // Do not let that background render clamp away the other area's saved pan.
    if (!enabled() || !session()?.multiLineActive || timeline.panelCount(area) < 2) return original.call(this, width, area);
    const current = typeof this.multiLineScroll === 'number' ? this.multiLineScroll : this.multiLineScroll?.[area];
    const value = clamp(current, bounds(width, area));
    if (typeof this.multiLineScroll !== 'object' || !this.multiLineScroll) this.multiLineScroll = { notes: value, events: value };
    else this.multiLineScroll[area] = value;
    return value;
  }));
  const release = state => {
    if (!state) return;
    state.canvas.style.cursor = state.cursor;
    try { if (state.canvas.hasPointerCapture?.(state.id)) state.canvas.releasePointerCapture(state.id); } catch { /* canceled pointers may already be released */ }
  };
  const cancel = () => { const state = pending; pending = null; release(state); };
  const busy = area => editor.interactionBusy || editor.directPlacement?.active || editor.spatialTool?.enabled || editor.noiseEditor?.active || editor.globalEvents?.active || editor.quickCurve?.active || timeline.bulkPreview || timeline.noteView || timeline.guideTool?.active || timeline.guideTool?.adding || timeline.guideTool?.drag || timeline.drag || timeline.eventInteraction?.drag || (area === 'notes' ? timeline.pendingHold || timeline.holdEndpointTarget?.() : timeline.eventInteraction?.pending || timeline.eventInteraction?.endpointTarget?.()) || doc?.querySelector?.('dialog[open],[role="dialog"][aria-modal="true"]') || globalThis.rpenMods?.runtime?.locks?.size;
  const consume = (event, payload) => { if (payload) payload.handled = true; event.preventDefault?.(); event.stopImmediatePropagation?.(); };
  const valid = state => active(state.area) && session() === state.session && session()?.chart === state.chart && !doc?.querySelector?.('dialog[open],[role="dialog"][aria-modal="true"]');
  const move = event => {
    const state = pending; if (!state || event.pointerId !== state.id) return;
    if (!valid(state)) { cancel(); return; }
    const dx = event.clientX - state.x, dy = event.clientY - state.y;
    if (!state.dragged && Math.hypot(dx, dy) >= MULTI_LINE_PAN_THRESHOLD) state.dragged = true;
    consume(event);
    if (state.dragged) { state.canvas.style.cursor = 'grabbing'; setOffset(state.area, state.offset - dx); }
  };
  const finish = (event, payload) => {
    const state = pending; if (!state || event.pointerId !== state.id) return;
    move(event); if (!pending) return;
    pending = null; consume(event, payload); release(state);
    if (!valid(state)) return;
    if (state.dragged) { swallow = { canvas: state.canvas, button: state.button, until: Date.now() + 700 }; return; }
    // Replay only the deferred pointer pair, never click/contextmenu. The guard
    // disables our own interception while preserving host canvas listeners.
    replaying = true;
    try {
      const Pointer = doc?.defaultView?.PointerEvent ?? globalThis.PointerEvent;
      if (Pointer && state.canvas.dispatchEvent) {
        for (const [type, source] of [['pointerdown', state.event], ['pointerup', event]]) {
          const copy = new Pointer(type, { bubbles: true, cancelable: true, pointerId: state.id, pointerType: source.pointerType || 'mouse', isPrimary: true, clientX: source.clientX, clientY: source.clientY, button: state.button, buttons: type === 'pointerdown' ? [1, 4, 2][state.button] : 0 });
          state.canvas.dispatchEvent(copy);
        }
      } else {
        const interaction = state.area === 'notes' ? timeline : timeline.eventInteraction;
        interaction.down(state.event); interaction.up(event);
      }
    } finally { replaying = false; }
  };
  const hook = payload => {
    if (replaying) return;
    const event = payload.event;
    if (event.type === 'pointerup' && pending) return finish(event, payload);
    if ((event.type === 'click' || event.type === 'contextmenu') && swallow && event.target === swallow.canvas && Date.now() <= swallow.until && (event.type === 'contextmenu' ? swallow.button === 2 : event.button === swallow.button)) { consume(event, payload); if (event.type === 'contextmenu' || swallow.button !== 2) swallow = null; return; }
    if (event.type !== 'pointerdown' || payload.handled) return;
    // A new physical press ends any old post-drag click suppression.
    swallow = null;
    const area = areaFor(event.target), button = { left: 0, middle: 1, right: 2 }[settings.value?.('multiLinePanButton')] ?? 0;
    if (!area || !active(area) || event.button !== button || modified(event) || pending || busy(area)) return;
    const point = timeline.point(event, canvasFor(area));
    if (area === 'notes' ? timeline.hit(point) || timeline.guideTool?.hit?.(point) : timeline.eventInteraction.hit(point)) return;
    const canvas = canvasFor(area);
    pending = { area, canvas, button, id: event.pointerId, x: event.clientX, y: event.clientY, offset: timeline.multiLineViewportOffset(canvas.clientWidth, area), event, cursor: canvas.style.cursor, session: session(), chart: session()?.chart, dragged: false };
    consume(event, payload);
    try { canvas.setPointerCapture?.(event.pointerId); } catch { /* non-native harness events */ }
  };
  cleanups.push(api.hook('input:before', hook, 120));
  const listen = (target, type, callback) => { target?.addEventListener?.(type, callback, true); cleanups.push(() => target?.removeEventListener?.(type, callback, true)); };
  const captureTarget = doc?.defaultView ?? globalThis.window;
  let widthPending = null;
  const preserveWidthOffset = event => {
    if (!event.target?.matches?.('.multi-line-width-controls input[type="range"]')) return;
    const area = session()?.multiLineMode; if (!active(area)) return;
    if (widthPending?.session === session() && widthPending.area === area) return;
    const state = widthPending = { area, session: session(), chart: session()?.chart, offset: timeline.multiLineViewportOffset(canvasFor(area).clientWidth, area) };
    queueMicrotask(() => {
      if (widthPending !== state) return;
      widthPending = null;
      if (active(area) && session() === state.session && session()?.chart === state.chart) setOffset(area, state.offset);
    });
  };
  listen(doc, 'input', preserveWidthOffset);
  listen(doc, 'change', preserveWidthOffset);
  const scrollElement = timeline.multiLineScrollElement;
  let scrollPointer = null;
  const releaseScroll = () => {
    const id = scrollPointer; scrollPointer = null;
    try { if (id !== null && scrollElement?.hasPointerCapture?.(id)) scrollElement.releasePointerCapture(id); } catch { /* already released */ }
  };
  const scrollMove = event => {
    if (scrollPointer === null || scrollPointer !== event.pointerId) return;
    if (!active(session()?.multiLineMode)) { releaseScroll(); return; }
    consume(event);
    const rect = scrollElement.getBoundingClientRect(); if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    scrollElement.value = String(Number(scrollElement.min) + (Number(scrollElement.max) - Number(scrollElement.min)) * ratio);
    const InputEvent = doc?.defaultView?.Event ?? globalThis.Event;
    scrollElement.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
  listen(scrollElement, 'pointerdown', event => {
    if (event.button !== 0 || !active(session()?.multiLineMode)) return;
    syncChrome(); scrollPointer = event.pointerId; consume(event);
    try { scrollElement.setPointerCapture?.(event.pointerId); } catch { /* synthetic browser events */ }
    scrollMove(event);
  });
  listen(captureTarget, 'pointermove', scrollMove);
  listen(captureTarget, 'pointerup', event => { if (scrollPointer === event.pointerId) { scrollMove(event); releaseScroll(); } });
  listen(captureTarget, 'pointercancel', event => { if (scrollPointer === event.pointerId) { consume(event); releaseScroll(); } });
  listen(scrollElement, 'lostpointercapture', releaseScroll);
  listen(captureTarget, 'blur', releaseScroll);
  cleanups.push(releaseScroll);
  listen(captureTarget, 'pointermove', move);
  listen(captureTarget, 'pointerup', event => finish(event));
  listen(captureTarget, 'pointercancel', event => { if (pending?.id === event.pointerId) { consume(event); cancel(); } });
  listen(captureTarget, 'blur', cancel);
  for (const area of ['notes', 'events']) listen(canvasFor(area), 'lostpointercapture', event => { if (pending?.id === event.pointerId) cancel(); });
  const center = (area = session()?.multiLineMode) => { if (active(area)) setOffset(area, bounds(canvasFor(area).clientWidth, area).center); };
  const reset = (area = session()?.multiLineMode) => { if (active(area)) setOffset(area, 0); };
  const toolbar = doc?.querySelector?.('.multi-line-head-controls');
  if (toolbar && doc?.createElement) for (const [label, action] of [['居中', center], ['复位', reset]]) {
    const button = doc.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset.rpenPlus = 'multi-line-pan'; button.title = `多线整体平移：${label}`;
    button.onclick = event => { event.preventDefault(); action(); }; toolbar.append(button); controls.push(button);
  }
  const sync = () => {
    const on = enabled();
    if (!active(session()?.multiLineMode)) releaseScroll();
    if (pending && (!valid(pending) || !on)) cancel();
    if (!on && enabledBefore) { for (const area of ['notes', 'events']) { const width = canvasFor(area).clientWidth; timeline.multiLineViewportOffset(width, area); } changed(); }
    enabledBefore = on;
    syncChrome();
    const visible = active(session()?.multiLineMode); for (const button of controls) button.hidden = !visible;
  };
  cleanups.push(settings.onChange?.(sync));
  cleanups.push(api.onFrame?.(sync));
  sync();
  const dispose = () => {
    if (disposed) return; cancel(); swallow = null; disposed = true;
    for (const element of scrollMinimums.keys()) restoreMinimum(element);
    for (const off of cleanups.reverse()) off?.();
    for (const button of controls) { button.onclick = null; button.remove(); }
    timeline.multiLineScroll = structuredClone(originalScroll); syncChrome(); changed();
  };
  return Object.assign(dispose, { sync, center, reset, status: () => ({ enabled: enabled(), active: active(session()?.multiLineMode), dragging: Boolean(pending?.dragged), pending: Boolean(pending), button: settings.value?.('multiLinePanButton') || 'left', offsets: { ...timeline.multiLineScroll } }) });
}
