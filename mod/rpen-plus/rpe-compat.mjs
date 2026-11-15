import { installClassicToolLayout } from './classic-tool-layout.mjs';

const PAIRS = [
  ['#clipboard-history', '#bpm'],
  ['#note-tracking-tool', '#metadata'],
  ['#collaboration-tool', '[data-pane="lines"]'],
  ['#diagnose', '#audio-analysis-tool'],
];
export function isRpeClassic(api) {
  const root = globalThis.document?.documentElement;
  if (root?.hasAttribute('data-editor-skin')) return root.dataset.editorSkin === 'rpe-classic';
  const skins = api?.editor?.editorSkins;
  return (skins?.runtime?.prepared?.record?.skin?.id ?? skins?.current) === 'rpe-classic';
}
export function installRpeCompatibility(api, settings) {
  const doc = globalThis.document, root = doc?.documentElement;
  if (!root) return Object.assign(() => {}, { refresh() {}, onChange: () => () => {}, active: false });
  const listeners = new Set(), records = new Map();
  const originalClass = root.classList.contains('rpp-rpe-active');
  const originalAttribute = root.getAttribute('data-rpp-rpe-active');
  let disposed = false, queued = false, active = false;
  const observer = new MutationObserver(schedule);
  const classicLayout = installClassicToolLayout(api, settings, schedule);
  function observe() {
    observer.observe(root, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-editor-skin', 'data-rpe-classic-active', 'id', 'data-pane'] });
  }
  function signal(next) {
    if (active === next) return;
    active = next;
    root.classList.toggle('rpp-rpe-active', next || originalClass);
    if (next) root.setAttribute('data-rpp-rpe-active', 'true');
    else if (originalAttribute === null) root.removeAttribute('data-rpp-rpe-active');
    else root.setAttribute('data-rpp-rpe-active', originalAttribute);
    doc.dispatchEvent(new CustomEvent('rpp-rpe-compat-changed', { detail: { active } }));
    for (const callback of [...listeners]) callback(active);
  }
  function forget(record, restore) {
    for (const entry of record) {
      if (restore && entry.node.isConnected && entry.node.parentNode === entry.destination && entry.anchor.isConnected)
        entry.anchor.before(entry.node);
      if(restore&&!entry.node.isConnected){const id=entry.node.id;const existing=id?doc.getElementById?.(id):null;const grid=doc.querySelector('[data-panel="chart"] .action-grid');if(!existing&&grid)grid.append(entry.node);}
      entry.anchor.remove();
    }
  }
  function findPair(selectors) {
    const home = doc.querySelector('#rpe-classic-home');
    if (home) return null;
    if (root.hasAttribute('data-rpe-classic-active')) return null;
    const grid = doc.querySelector('[data-panel="chart"] .action-grid');
    if (!grid) return null;
    const nodes = selectors.map(selector => grid.querySelector(selector));
    return nodes.every(node => node && (node.parentElement === grid || node.parentElement.matches('.skin-control-group'))) ? nodes : null;
  }
  function swap(nodes) {
    const [a, b] = nodes;
    if (a === b || a.contains(b) || b.contains(a)) return null;
    const aAnchor = doc.createComment('rpp-rpe-return'), bAnchor = doc.createComment('rpp-rpe-return');
    const aParent = a.parentNode, bParent = b.parentNode;
    a.before(aAnchor); b.before(bAnchor);
    aAnchor.after(b); bAnchor.after(a);
    return [
      { node: a, anchor: aAnchor, destination: bParent },
      { node: b, anchor: bAnchor, destination: aParent },
    ];
  }
  function refresh() {
    if (disposed) return;
    observer.disconnect();
    try {
      const next = isRpeClassic(api);
      for (const [index, record] of records) {
        const nodes = next ? findPair(PAIRS[index]) : null;
        const valid = nodes && record.every((entry, i) => entry.node === nodes[i] && entry.node.parentNode === entry.destination && entry.anchor.isConnected);
        if (!valid) { forget(record, true); records.delete(index); }
      }
      if (next) for (let index = 0; index < PAIRS.length; index++) {
        if (records.has(index)) continue;
        const nodes = findPair(PAIRS[index]);
        if (nodes) { const record = swap(nodes); if (record) records.set(index, record); }
      }
      classicLayout.refresh(next);
      signal(next);
    } finally { if (!disposed) observe(); }
  }
  function schedule(changes) {
    if (Array.isArray(changes) && !changes.some(change => change.type === 'attributes' || [...change.addedNodes, ...change.removedNodes].some(node => node.nodeType === 1 && (node.matches?.('#rpe-classic-home,.rc-home-slot,button,[data-pane]') || node.querySelector?.('#rpe-classic-home,.rc-home-slot,button,[data-pane]'))))) return;
    if (disposed || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; refresh(); });
  }
  doc.addEventListener('rpen-editor-skin-changed', schedule);
  const offState = api?.on?.('editor:state', schedule);
  const dispose = () => {
    if (disposed) return;
    disposed = true; observer.disconnect();
    classicLayout.dispose();
    doc.removeEventListener('rpen-editor-skin-changed', schedule);
    if (typeof offState === 'function') offState();
    for (const record of records.values()) forget(record, true);
    records.clear(); signal(false); listeners.clear();
  };
  dispose.refresh = refresh;
  dispose.onChange = callback => { listeners.add(callback); return () => listeners.delete(callback); };
  Object.defineProperty(dispose, 'active', { get: () => active });
  refresh();
  return dispose;
}
