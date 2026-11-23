const NAV = 'body > header > nav';
const HEADER = 'body > header';
const CLASSIC = '#rpe-classic-toolbar';

// The Classic layout hides the real header and renders its own toolbar in .transport.
export function installLobbyEntry({ document: doc, toggle, settings, setFloating, window: win = globalThis.window }) {
  const root = doc.documentElement;
  const find = selector => doc.querySelector?.(selector);
  let mode, slot, observer;
  const available = element => {
    if (!element) return false;
    for (let node = element; node && node !== doc.body; node = node.parentElement) {
      if (node.hidden || win?.getComputedStyle?.(node)?.display === 'none') return false;
    }
    return true;
  };
  function place() {
    const top = mode === 'top';
    const classic = root?.hasAttribute?.('data-rpe-classic-active');
    const toolbar = top && classic && find(CLASSIC);
    const header = top && !classic && find(HEADER);
    const nav = header && (find(NAV) || header);
    let parent = doc.body, nextSlot = top ? 'fallback' : 'floating';
    if (available(toolbar)) { parent = toolbar; nextSlot = 'classic-toolbar'; }
    else if (available(nav)) { parent = nav; nextSlot = 'header'; }
    const focused = doc.activeElement === toggle;
    if (top) setFloating?.(false);
    if (slot !== nextSlot) { slot = nextSlot; toggle.setAttribute('data-lobby-entry', slot); }
    if ((toggle.parentElement ?? toggle.parent) !== parent) {
      if (nextSlot === 'header' && parent === nav && nav !== header && parent.prepend) parent.prepend(toggle);
      else parent.append(toggle);
      if (focused) toggle.focus?.({ preventScroll: true });
    }
    if (!top) setFloating?.(true);
  }
  function read() {
    mode = settings.value?.('lobbyEntryMode') === 'top' ? 'top' : 'floating';
    place();
  }
  read();
  const off = settings.onChange?.(key => { if (key === 'lobbyEntryMode') read(); });
  const onSkin = () => { if (mode === 'top') place(); };
  doc.addEventListener?.('rpen-editor-skin-changed', onSkin);
  if (win?.MutationObserver && root) {
    const surfaces = 'header,nav,.transport,#rpe-classic-toolbar';
    const isHostSurface = node => node?.matches?.(surfaces) && !node.closest?.('.rpen-plus-lobby');
    const containsSurface = node => ['.transport', CLASSIC, 'header'].some(selector => node.querySelector?.(selector));
    const changesSurface = record => {
      if (record.target === root) return true;
      if (record.type === 'attributes') return isHostSurface(record.target);
      return [...record.addedNodes, ...record.removedNodes].some(node => node === toggle || isHostSurface(node) ||
        (!node.closest?.('.rpen-plus-lobby') && containsSurface(node)));
    };
    observer = new win.MutationObserver(records => { if (mode === 'top' && records.some(changesSurface)) place(); });
    observer.observe(root, { attributes: true, attributeFilter: ['data-editor-skin', 'data-rpe-classic-active'] });
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  }
  return () => { observer?.disconnect(); doc.removeEventListener?.('rpen-editor-skin-changed', onSkin); off?.(); };
}
