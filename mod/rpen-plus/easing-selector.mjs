const EASING_TYPES = {
  Linear: { out: 1 },
  Sine: { out: 2, in: 3, inout: 6 },
  Quad: { out: 4, in: 5, inout: 7 },
  Cubic: { out: 8, in: 9, inout: 12 },
  Quart: { out: 10, in: 11, inout: 13 },
  Quint: { out: 14, in: 15 },
  Expo: { out: 16, in: 17 },
  Circ: { out: 18, in: 19, inout: 22 },
  Back: { out: 20, in: 21, inout: 23 },
  Elastic: { out: 24, in: 25, inout: 29 },
  Bounce: { out: 26, in: 27, inout: 28 },
};
const DIRECTION_LABEL = { out: 'Out', in: 'In', inout: 'InOut' };
const EASING_ROW = 'rpefeel-easing';
const decodeEasing = value => {
  for (const [type, map] of Object.entries(EASING_TYPES)) {
    for (const [direction, number] of Object.entries(map)) if (number === value) return { type, direction };
  }
  return null;
};
export function installEasingRow() {
  const records = new Map();
  let draft = null;
  let restoring = false;
  let applyingInput = false;
  const valid = select => select.options.length === 29 && select.options[0]?.value === '1' && /Linear/i.test(select.options[0]?.textContent ?? '');
  const build = select => {
    const row = document.createElement('div');
    row.className = 'rpefeel-easing';
    row.dataset.modInteractive = 'true';
    row.style.cssText = 'display:flex;gap:6px;align-items:center;width:100%';
    const number = document.createElement('input');
    number.className = 'rpefeel-easing-number';
    number.type = 'number'; number.min = '1'; number.max = '29'; number.step = '1';
    number.setAttribute('aria-label', '缓动编号');
    number.style.cssText = 'box-sizing:border-box;flex:0 0 48px;width:48px;height:48px;min-width:0;padding:2px;text-align:center';
    const direction = document.createElement('select');
    const type = document.createElement('select');
    direction.setAttribute('aria-label', '缓动方向'); type.setAttribute('aria-label', '缓动类型');
    for (const control of [direction, type]) control.style.cssText = 'box-sizing:border-box;flex:1 1 0;width:0;min-width:0;height:48px';
    for (const [value, label] of Object.entries(DIRECTION_LABEL)) direction.add(new Option(label, value));
    for (const name of Object.keys(EASING_TYPES)) type.add(new Option(name, name));
    const sync = value => {
      const decoded = decodeEasing(value); if (!decoded) return;
      type.value = decoded.type; direction.value = decoded.direction;
      for (const option of direction.options) option.disabled = !Object.hasOwn(EASING_TYPES[decoded.type], option.value);
      direction.disabled = decoded.type === 'Linear';
    };
    const apply = value => {
      if (!select.isConnected) return;
      select.value = String(value); number.value = String(value); sync(value);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    number.value = select.value; sync(Number(select.value));
    number.oninput = () => {
      const raw=number.value;
      const value=raw!=='' && decodeEasing(Number(raw)) ? Number(raw) : 1;
      draft={raw}; sync(value);
      select.value=String(value); applyingInput=true; try { select.dispatchEvent(new Event('change',{bubbles:true})); } finally { applyingInput=false; }
    };
    const commit = () => {
      if(restoring || applyingInput || !number.isConnected) return;
      const value=number.value!=='' && decodeEasing(Number(number.value)) ? Number(number.value) : 1;
      draft=null;
      if(String(value)===select.value) {number.value=String(value);sync(value);return;}
      apply(value);
    };
    number.onblur = commit;
    number.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commit(); } };
    const fromSelectors = () => { const map = EASING_TYPES[type.value]; apply(map[direction.value] ?? map.out); };
    type.onchange = fromSelectors; direction.onchange = fromSelectors;
    const onOriginalChange = () => { if (document.activeElement !== number) { number.value = select.value; sync(Number(select.value)); } };
    select.addEventListener('change', onOriginalChange);
    row.append(number, direction, type);
    const display = select.style.display;
    select.style.display = 'none'; select.after(row);
    records.set(select, {row, display, onOriginalChange});
    if(draft) { restoring=true;number.value=draft.raw;sync(decodeEasing(Number(draft.raw))?Number(draft.raw):1);number.focus({preventScroll:true});number.value='';number.value=draft.raw;restoring=false; }
  };
  const scan = () => {
    for (const [select, record] of records) if (!select.isConnected) { record.row.remove(); select.removeEventListener('change', record.onOriginalChange); records.delete(select); }
    for (const select of document.querySelectorAll('select')) if (!records.has(select) && !select.closest('.rpefeel-easing') && valid(select)) build(select);
  };
  let queued=false,disposed=false;const schedule=mutations=>{if(disposed||queued)return;const relevant=mutations.some(m=>!m.target.closest?.('.rpefeel-easing,.rpp-numeric-companion')&&[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches?.('select,option')||n.querySelector?.('select,option'))));if(!relevant)return;queued=true;queueMicrotask(()=>{queued=false;if(!disposed)scan();});};
  const observer = new MutationObserver(schedule); observer.observe(document.body, {childList:true, subtree:true}); scan();
  return () => { disposed=true;observer.disconnect(); for (const [select, record] of records) { select.style.display = record.display; select.removeEventListener('change', record.onOriginalChange); record.row.remove(); } records.clear(); };
}
