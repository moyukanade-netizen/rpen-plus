const FEATURE = 'smooth-transitions';
const EASING = 'cubic-bezier(.4,0,.2,1)';
const LOBBY = '.rpen-plus-lobby';
const TRACKED = '.workspace, #home, .inspector section[data-panel], dialog.rpp-panel, .rpen-plus-lobby';
const CSS = `
html[data-rpp-smooth] .rpen-plus-lobby:not([hidden]),
html[data-rpp-smooth] dialog.rpp-panel[open],
html[data-rpp-smooth] .rpen-plus-lobby .lobby-content::before{animation:none!important}
[data-rpp-smooth-closing]{pointer-events:none!important}
`;

export function installSmoothTransitions(api, settings) {
  const doc = globalThis.document, win = doc?.defaultView ?? globalThis;
  if (!doc?.documentElement || !api.editor) return () => {};
  const root = doc.documentElement, media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const animations = new Map(), gates = new Map(), offs = [];
  const baseAlphas=new WeakMap();
  let seen = new WeakMap(), disposed = false, observing = false, markerOwned = false;
  let enabled = settings?.get?.(FEATURE) === true, reduced = !!media?.matches;
  const style = api.style(CSS);
  const active = () => enabled && !reduced && !disposed;
  const visible = node => !!node?.isConnected && (node.matches?.('dialog.rpp-panel') ? !!node.open : !node.hidden);
  const cancelNode = node => animations.get(node)?.finish();
  const baseOpacity = node => {
    if(animations.has(node)&&baseAlphas.has(node))return baseAlphas.get(node);
    try { const value=win.getComputedStyle?.(node)?.opacity;if(value!==undefined&&value!==null&&value!==''){const n=Number(value);if(Number.isFinite(n))return Math.max(0,Math.min(1,n));} } catch {}
    return 1;
  };
  const currentOpacity = (node, fallback) => {
    if (!animations.has(node)) return fallback;
    try {
      const value = win.getComputedStyle?.(node)?.opacity;
      const number = value == null || value === '' ? NaN : Number(value);
      if (Number.isFinite(number)) return Math.max(0, Math.min(1, number));
    } catch { /* A host without computed styles can use the stable alpha baseline. */ }
    return fallback;
  };
  const play = (node, from, to, duration, phase = 'enter', done = () => {}) => {
    const animation = node.animate([{ opacity: from }, { opacity: to }], { duration, easing: EASING, fill: 'both' });
    node.setAttribute('data-rpp-transition', phase);
    let finished = false;
    const record = { timer: null, finish() {
      if (finished) return;
      finished = true;
      win.clearTimeout(record.timer);
      if (animations.get(node) === record) {
        animations.delete(node);
        node.removeAttribute('data-rpp-transition');
      }
      // Commit native hidden before releasing the held final closing frame.
      try { done(); } finally { animation.cancel(); }
    } };
    animations.set(node, record);
    record.timer = win.setTimeout(() => record.finish(), duration + 50);
    animation.finished?.then(() => record.finish(), () => record.finish());
  };
  const animateEntry = (node, fromOverride,targetOverride) => {
    if (!active() || !visible(node) || typeof node.animate !== 'function') return;
    if(node.matches?.('.workspace, #home')&&root.hasAttribute('data-rpp-navigation'))return;
    const [from, duration] = node.matches?.(LOBBY) ? [0, 280]
      : node.matches?.('.workspace') ? [.25, 320]
      : node.matches?.('#home') ? [.35, 280]
      : node.matches?.('.inspector section[data-panel]') ? [.3, 220] : [.25, 260];
    const target=targetOverride??baseOpacity(node);baseAlphas.set(node,target);play(node,fromOverride??from*target,target,duration);
  };
  const settleGate = gate => {
    gate.closing = false;
    gate.descriptor.set.call(gate.node, gate.desired);
    gate.node.removeAttribute('data-rpp-smooth-closing');
  };
  const register = node => {
    if (!active() || !node?.matches?.(LOBBY) || gates.has(node)) return;
    const own = Object.getOwnPropertyDescriptor(node, 'hidden');
    if (own && !own.configurable) return;
    let descriptor = own, prototype = node;
    while (!descriptor && (prototype = Object.getPrototypeOf(prototype))) descriptor = Object.getOwnPropertyDescriptor(prototype, 'hidden');
    if (!descriptor?.get || !descriptor?.set) return;
    const gate = { node, own, descriptor, desired: descriptor.get.call(node), closing: false };
    gates.set(node, gate);
    Object.defineProperty(node, 'hidden', {
      configurable: true, enumerable: descriptor.enumerable,
      get() { return gate.closing ? gate.desired : descriptor.get.call(node); },
      set(value) {
        const desired = Boolean(value);
        if (gate.closing && desired) return;
        const wasVisible = !descriptor.get.call(node), wasClosing = gate.closing;
        if (!desired && wasVisible && !wasClosing) return;
        const targetAlpha=baseOpacity(node);const from = currentOpacity(node, desired ? targetAlpha : 0);baseAlphas.set(node,targetAlpha);
        cancelNode(node);
        gate.desired = desired;
        if (!desired) {
          descriptor.set.call(node, false);
          seen.set(node, true);
          if (!wasVisible || wasClosing) animateEntry(node, from,targetAlpha);
        } else if (wasVisible && active() && node.isConnected && typeof node.animate === 'function') {
          gate.closing = true;
          seen.set(node, false);
          node.setAttribute('data-rpp-smooth-closing', '');
          play(node, from, 0, 200, 'exit', () => settleGate(gate));
        } else { descriptor.set.call(node, true); seen.set(node, false); }
      },
    });
  };
  const restoreGate = (node, gate) => {
    cancelNode(node);
    if (gate.closing) settleGate(gate);
    if (gate.own) Object.defineProperty(node, 'hidden', gate.own); else delete node.hidden;
    gates.delete(node);
  };
  const watch = node => {
    // A prior native-hidden mutation can arrive after the setter starts closing.
    // Semantic hidden is already true, but its held fade must finish normally.
    if (gates.get(node)?.closing) return;
    const next = visible(node), previous = seen.get(node) ?? false;
    seen.set(node, next);
    if (!next) cancelNode(node);
    else if (!previous) animateEntry(node);
  };
  const discover = node => {
    if (!node || node.nodeType === 3) return;
    if (node.matches?.(LOBBY)) { register(node); seen.set(node, visible(node)); }
    // Text edits and empty inline nodes must not trigger subtree scans.
    if (node.nodeType !== 1 || !(node.childElementCount > 0) || !['DIV', 'SECTION', 'MAIN', 'ASIDE'].includes(node.tagName)) return;
    for (const child of node.querySelectorAll?.(LOBBY) ?? []) { register(child); seen.set(child, visible(child)); }
  };
  const Observer = win.MutationObserver;
  const observer = Observer ? new Observer(records => {
    if (!active()) return;
    const added = new Set(), changed = new Set();
    let removed = false;
    for (const { target, attributeName, addedNodes, removedNodes } of records) {
      for (const node of addedNodes ?? []) {
        if (node?.nodeType === 3) continue;
        if (node?.matches?.(LOBBY) || (node?.nodeType === 1 && node.childElementCount > 0 && ['DIV', 'SECTION', 'MAIN', 'ASIDE'].includes(node.tagName))) added.add(node);
      }
      if (removedNodes?.length) removed = true;
      if ((attributeName === 'hidden' || attributeName === 'open') && target.matches?.(TRACKED)) changed.add(target);
    }
    for (const node of added) {
      if (![...added].some(other => other !== node && other.contains?.(node))) discover(node);
    }
    if (removed) {
      for (const [node, gate] of [...gates]) if (!node.isConnected) restoreGate(node, gate);
      for (const node of [...animations.keys()]) if (!node.isConnected) cancelNode(node);
    }
    for (const node of changed) watch(node);
  }) : null;
  const cancelWork = () => {
    for (const record of [...animations.values()]) record.finish();
    for (const gate of gates.values()) if (gate.closing) settleGate(gate);
  };
  const baseline = () => {
    seen = new WeakMap();
    for (const node of doc.body?.querySelectorAll?.(TRACKED) ?? []) { seen.set(node, visible(node)); register(node); }
  };
  const sync = () => {
    if (active()) {
      if (!observing) { baseline(); observer?.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open'] }); observing = true; }
      if (!root.hasAttribute('data-rpp-smooth')) { root.setAttribute('data-rpp-smooth', ''); markerOwned = true; }
    } else {
      observer?.disconnect(); observing = false;
      cancelWork();
      for (const [node, gate] of [...gates]) restoreGate(node, gate);
      if (markerOwned) { root.removeAttribute('data-rpp-smooth'); markerOwned = false; }
    }
  };
  // Hosts with MutationObserver need no editor-state subscriptions or repeated queries.
  if (!Observer) {
    const stateChanged = () => { if (active()) for (const node of doc.body?.querySelectorAll?.(TRACKED) ?? []) watch(node); };
    for (const name of ['editor:state', 'editor:chart']) offs.push(api.on(name, stateChanged));
  }
  win.addEventListener?.('resize', cancelWork);
  offs.push(() => win.removeEventListener?.('resize', cancelWork));
  offs.push(settings?.onChange?.(key => { if (key === FEATURE) { enabled = settings?.get?.(FEATURE) === true; sync(); } }));
  const motionChanged = event => { reduced = event.matches; sync(); };
  if (media?.addEventListener) media.addEventListener('change', motionChanged); else media?.addListener?.(motionChanged);
  sync();
  return () => {
    if (disposed) return;
    disposed = true; sync();
    for (const off of offs) if (typeof off === 'function') off();
    if (media?.removeEventListener) media.removeEventListener('change', motionChanged); else media?.removeListener?.(motionChanged);
    style.remove();
  };
}
