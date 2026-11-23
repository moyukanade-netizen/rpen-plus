// Keep the host range (and its listeners) authoritative; never patch its value setter.
const TARGET = '#settings-modal input[type="range"],#settings-dialog input[type="range"],.multi-line-width-controls input[type="range"]';
const OWN = '.rpp-range-companion';
const COMPANION = 'input[type="number"],.rpefeel-number,.rpefeel-numeric,.rc-number';

export function installNumericRanges(api) {
  const doc = document, records = new Map(), offs = [];
  let disposed = false, queued = false;
  const style = api.style('.rpp-range-companion{display:inline-flex;align-items:center;margin-inline:5px;max-width:100%}.rpp-range-companion[hidden]{display:none!important}.rpp-range-companion input{width:82px;min-width:45px;max-width:100%}.rpp-range-companion input[aria-invalid=true]{outline:1px solid #ff8d8d}');
  const scope = range => range.closest('.multi-line-width-controls,label,.field,.rc-field,.skin-control-group') ?? range.parentElement;
  const conflict = range => [...(scope(range)?.querySelectorAll(COMPANION) ?? [])].some(node => !records.get(range)?.box.contains(node));
  const eligible = range => range.isConnected && range.matches(TARGET) && range.id !== 'multi-line-scroll' && !range.closest('#multi-line-scroll') && !conflict(range);
  const hidden = range => {
    for (let node = range; node; node = node.parentElement) {
      if (node.hidden || node.getAttribute('aria-hidden') === 'true') return true;
      const css = getComputedStyle(node);
      if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse') return true;
    }
    return false;
  };
  const setAttr = (node, name, value) => {
    if (value === null) { if (node.hasAttribute(name)) node.removeAttribute(name); }
    else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  };
  function attach(range) {
    const box = doc.createElement('span'), input = doc.createElement('input');
    box.className = 'rpp-range-companion'; box.dataset.modInteractive = 'true';
    input.type = 'number'; input.inputMode = 'decimal';
    input.setAttribute('aria-label', (range.getAttribute('aria-label') || range.title || range.id || '数值') + '直接输入');
    box.append(input); range.after(box);
    const clearError = () => { input.setCustomValidity(''); input.removeAttribute('aria-invalid'); };
    const sync = (force = false) => {
      for (const name of ['min', 'max', 'step']) setAttr(input, name, range.getAttribute(name));
      // range defaults differ from number defaults. Reflect effective range limits.
      if (!range.hasAttribute('min')) setAttr(input, 'min', '0');
      if (!range.hasAttribute('max')) setAttr(input, 'max', '100');
      if (!range.hasAttribute('step')) setAttr(input, 'step', '1');
      const disabled = range.matches(':disabled'), invisible = hidden(range);
      if (input.disabled !== disabled) input.disabled = disabled;
      if (box.hidden !== invisible) box.hidden = invisible;
      if (force || doc.activeElement !== input) { if (input.value !== range.value) input.value = range.value; clearError(); }
    };
    const reject = () => { input.setCustomValidity('请输入有效的有限数值'); input.setAttribute('aria-invalid', 'true'); };
    const apply = event => {
      event?.stopPropagation();
      if (disposed || !eligible(range) || range.matches(':disabled') || hidden(range)) { sync(true); return; }
      const raw = input.value.trim();
      if (!raw || !Number.isFinite(Number(raw)) || input.validity.badInput) { reject(); return; }
      // cloneNode preserves min/value-attribute step bases (including fractional and
      // exponent steps). The browser does the same clamping/rounding as the slider.
      const probe = range.cloneNode(false); probe.value = raw;
      const value = probe.value;
      if (!value || !Number.isFinite(Number(value))) { reject(); return; }
      clearError();
      if (range.value !== value) {
        range.value = value;
        range.dispatchEvent(new Event('input', { bubbles: true }));
        range.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync(true);
    };
    const key = event => {
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); if (!event.repeat && !event.isComposing) apply(); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); sync(true); }
    };
    const rangeSync = () => sync(true);
    const localInput = event => { event.stopPropagation(); clearError(); };
    input.addEventListener('input', localInput);
    input.addEventListener('change', apply);
    input.addEventListener('keydown', key);
    range.addEventListener('input', rangeSync);
    range.addEventListener('change', rangeSync);
    records.set(range, { box, sync, off() {
      input.removeEventListener('input', localInput); input.removeEventListener('change', apply); input.removeEventListener('keydown', key);
      range.removeEventListener('input', rangeSync); range.removeEventListener('change', rangeSync); box.remove();
    } });
    sync(true);
  }
  function scan() {
    queued = false;
    if (disposed) return;
    for (const [range, record] of records) {
      if (!eligible(range) || !record.box.isConnected || record.box.parentElement !== range.parentElement) { record.off(); records.delete(range); }
      else record.sync();
    }
    for (const range of doc.querySelectorAll(TARGET)) if (!records.has(range) && eligible(range)) attach(range);
  }
  const schedule = () => { if (!disposed && !queued) { queued = true; queueMicrotask(scan); } };
  const observer = new MutationObserver(changes => {
    // Our own attributes/children cannot affect host eligibility. Ignoring them
    // also prevents a scan -> hidden/value update -> observer feedback loop.
    if (changes.some(change => !change.target.closest?.(OWN) && (change.type === 'attributes' || [...change.addedNodes, ...change.removedNodes].some(node => node.nodeType === 1 && !node.matches?.(OWN))))) schedule();
  });
  observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'min', 'max', 'step', 'value', 'disabled', 'hidden', 'style', 'class', 'open', 'aria-hidden'] });
  doc.addEventListener('rpen-editor-skin-changed', schedule);
  doc.addEventListener('focusin', schedule);
  for (const name of ['editor:state', 'mod:loaded', 'mod:unloaded']) if (api.on) offs.push(api.on(name, schedule));
  if (api.on) offs.push(api.on('settings:loaded', () => { if (!disposed) { for (const record of records.values()) record.sync(true); schedule(); } }));
  scan();
  return () => {
    if (disposed) return;
    disposed = true; observer.disconnect();
    doc.removeEventListener('rpen-editor-skin-changed', schedule); doc.removeEventListener('focusin', schedule);
    for (const off of offs) off?.();
    for (const record of records.values()) record.off();
    records.clear(); style.remove();
  };
}
