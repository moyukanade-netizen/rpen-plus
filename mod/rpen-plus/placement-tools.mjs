import { isRpeClassic } from './rpe-compat.mjs';
export function installToolbarSwap(api, settings) {
  const doc = globalThis.document;
  if (!doc?.documentElement) return () => {};
  let records = null, disposed = false, queued = false;
  const restore = () => {
    if (!records) return;
    for (const { node, anchor } of records) { if (anchor.parentNode) anchor.replaceWith(node); anchor.remove(); }
    records = null;
  };
  const refresh = () => {
    if (disposed) return;
    if (isRpeClassic(api) || globalThis.rpenMods?.runtime?.loaded?.has('rpe-feel')) { restore(); return; }
    const upper = doc.querySelector('.timeline-head'), lower = doc.querySelector('.editor-footer');
    if (records && records[0].node === upper && records[1].node === lower && upper?.isConnected && lower?.isConnected) return;
    restore();
    if (!upper?.parentNode || !lower?.parentNode || upper.contains(lower) || lower.contains(upper)) return;
    const first = doc.createComment('rpp-toolbar-upper'), second = doc.createComment('rpp-toolbar-lower');
    upper.before(first); lower.before(second);
    first.after(lower); second.after(upper);
    records = [{ node: upper, anchor: first }, { node: lower, anchor: second }];
  };
  const schedule = () => { if (disposed || queued) return; queued = true; queueMicrotask(() => { queued = false; refresh(); }); };
  const observer = new MutationObserver(schedule);
  observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-editor-skin', 'data-rpe-classic-active'] });
  const offs = ['editor:state', 'mod:loaded', 'mod:unloaded'].map(name => api.on?.(name, schedule));
  doc.addEventListener('rpen-editor-skin-changed', schedule);
  refresh();
  return Object.assign(() => { if (disposed) return; disposed = true; observer.disconnect(); for (const off of offs) off?.(); doc.removeEventListener('rpen-editor-skin-changed', schedule); restore(); }, { refresh });
}
