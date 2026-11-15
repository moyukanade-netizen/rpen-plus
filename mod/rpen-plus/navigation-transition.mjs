const FEATURE = 'smooth-transitions';
const MARKER = 'data-rpp-navigation';
const CSS = `
html[data-rpp-navigation]::view-transition-group(root){animation-duration:320ms;animation-timing-function:cubic-bezier(.4,0,.2,1)}
html[data-rpp-navigation]::view-transition-old(root),
html[data-rpp-navigation]::view-transition-new(root){animation-duration:320ms;animation-timing-function:cubic-bezier(.4,0,.2,1);animation-fill-mode:both;mix-blend-mode:normal}
html[data-rpp-navigation]::view-transition-old(root){animation-name:rpp-navigation-out}
html[data-rpp-navigation]::view-transition-new(root){animation-name:rpp-navigation-in}
@keyframes rpp-navigation-out{from{opacity:1}to{opacity:0}}
@keyframes rpp-navigation-in{from{opacity:0}to{opacity:1}}
`;

// Keep the old frame for the browser's snapshot, then apply the host's latest
// visibility requests together. Host reads see their requested state immediately.
// No live element, canvas bitmap, renderer, or layout transform is modified.
export function installNavigationTransition(api, settings) {
  const doc = globalThis.document, win = doc?.defaultView ?? globalThis;
  if (!doc?.documentElement || !api.editor || typeof doc.startViewTransition !== 'function') return () => {};
  const root = doc.documentElement, media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const gates = new Map();
  let enabled = settings?.get?.(FEATURE) === true, reduced = !!media?.matches;
  let disposed = false, current = null, ownsMarker = false;
  const style = api.style(CSS);
  const active = () => enabled && !reduced && !disposed;
  const flush = () => {
    for (const gate of gates.values()) if (gate.pending) {
      gate.pending = false;
      gate.descriptor.set.call(gate.node, gate.desired);
    }
  };
  const stop = () => {
    const prior = current;
    current = null; // Late callbacks from skipped captures cannot apply new requests.
    flush();
    try { prior?.transition?.skipTransition(); } catch {}
  };
  const begin = () => {
    const record = { pending: true, transition: null };
    current = record;
    try {
      const transition = doc.startViewTransition(() => {
        if (current !== record || disposed) return;
        flush();
        record.pending = false;
      });
      record.transition = transition;
      // A rejected capture still must commit the host's visibility requests.
      Promise.resolve(transition.updateCallbackDone).catch(() => {
        if (current === record) { flush(); record.pending = false; }
      });
      Promise.resolve(transition.ready).catch(() => {});
      Promise.resolve(transition.finished).then(() => {
        if (current === record) { flush(); current = null; }
      }, () => {
        if (current === record) { flush(); current = null; }
      });
    } catch {
      if (current === record) { flush(); current = null; }
    }
  };
  const register = (node, navigation) => {
    if (!node || gates.has(node)) return;
    const own = Object.getOwnPropertyDescriptor(node, 'hidden');
    if (own && !own.configurable) return;
    let descriptor = own, prototype = node;
    while (!descriptor && (prototype = Object.getPrototypeOf(prototype))) descriptor = Object.getOwnPropertyDescriptor(prototype, 'hidden');
    if (!descriptor?.get || !descriptor?.set) return;
    const gate = { node, own, descriptor, desired: descriptor.get.call(node), pending: false };
    gates.set(node, gate);
    Object.defineProperty(node, 'hidden', {
      configurable: true, enumerable: descriptor.enumerable,
      get() { return gate.pending ? gate.desired : descriptor.get.call(node); },
      set(value) {
        const desired = Boolean(value);
        const previous = gate.pending ? gate.desired : descriptor.get.call(node);
        if (desired === previous) return;
        if (!active() || (!navigation && !current?.pending)) {
          descriptor.set.call(node, desired);
          return;
        }
        if (current && !current.pending) stop();
        gate.desired = desired;
        gate.pending = true;
        if (!current) begin();
      },
    });
  };
  const sync = () => {
    if (active()) {
      for (const selector of ['#home', '.workspace', '.transport']) register(doc.querySelector?.(selector), selector !== '.transport');
      if (!root.hasAttribute(MARKER)) { root.setAttribute(MARKER, ''); ownsMarker = true; }
    } else {
      stop();
      for (const [node, gate] of gates) {
        if (gate.own) Object.defineProperty(node, 'hidden', gate.own); else delete node.hidden;
      }
      gates.clear();
      if (ownsMarker) { root.removeAttribute(MARKER); ownsMarker = false; }
    }
  };
  const off = settings?.onChange?.(key => {
    if (key === FEATURE) { enabled = settings?.get?.(FEATURE) === true; sync(); }
  });
  const motionChanged = event => { reduced = event.matches; sync(); };
  if (media?.addEventListener) media.addEventListener('change', motionChanged); else media?.addListener?.(motionChanged);
  win.addEventListener?.('resize', stop);
  sync();
  return () => {
    if (disposed) return;
    disposed = true;
    sync();
    if (typeof off === 'function') off();
    if (media?.removeEventListener) media.removeEventListener('change', motionChanged); else media?.removeListener?.(motionChanged);
    win.removeEventListener?.('resize', stop);
    style.remove();
  };
}
