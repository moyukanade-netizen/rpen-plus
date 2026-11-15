import { parseShortcut } from '@rpen/core/shortcut-spec.mjs';
import { shortcutFromEvent } from '@rpen/ui/mod-runtime.mjs';
import { effectiveHostShortcuts } from './host-shortcuts.mjs';
import { SHORTCUT_LABELS, SHORTCUT_FEATURES } from './tool-shortcuts.mjs';
const SETTING = 'buttonShortcutBindings';
export const BUTTON_SELECTOR = 'button,input[type="button"],input[type="submit"],[role="button"]';
const TEXT_TARGET = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
const normalize = value => typeof value === 'string' ? parseShortcut(value).value || '' : '';
const text = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
const labelOf = node => text(node.getAttribute('aria-label') || (node.tagName === 'INPUT' ? node.value : node.textContent) || node.title);
const quote = value => '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r\f]/g, c => '\\' + c.charCodeAt(0).toString(16) + ' ') + '"';
const escapeId = value => globalThis.CSS?.escape ? CSS.escape(value) : [...String(value)].map(c => '\\' + c.codePointAt(0).toString(16) + ' ').join('');
const matchesButton = node => !!node?.matches?.(BUTTON_SELECTOR);
export function validateButtonBindings(raw) {
  const map = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > 200) throw Error('按钮快捷键最多保存 200 项');
  const result = Object.create(null);
  for (const [selector, item] of Object.entries(map)) {
    if (!selector || selector.length > 2048 || !item || typeof item !== 'object' || Array.isArray(item) ||
        typeof item.tag !== 'string' || !/^[A-Z][A-Z0-9-]{0,99}$/.test(item.tag) ||
        typeof item.label !== 'string' || typeof item.text !== 'string' || item.label.length > 300 || item.text.length > 300 ||
        typeof item.shortcut !== 'string' || !normalize(item.shortcut)) throw Error('按钮快捷键配置无效');
    result[selector] = { shortcut: normalize(item.shortcut), label: item.label, tag: item.tag, text: item.text };
  }
  return result;
}
const readBindings = settings => { try { return validateButtonBindings(settings.value(SETTING) ?? '{}'); } catch { return Object.create(null); } };
export function describeButton(node, root = document) {
  if (!matchesButton(node)) return null;
  const unique = selector => { try { const found = root.querySelectorAll(selector); return found.length === 1 && found[0] === node; } catch { return false; } };
  const candidates = [];
  if (node.id) candidates.push('#' + escapeId(node.id));
  for (const name of ['data-rpen-plus', 'aria-label']) if (node.getAttribute(name)) candidates.push(node.localName + '[' + name + '=' + quote(node.getAttribute(name)) + ']');
  let path = '', current = node;
  while (current?.nodeType === 1) {
    const tag = current.localName;
    const siblings = [...(current.parentElement?.children ?? [current])].filter(other => other.localName === tag);
    path = tag + ':nth-of-type(' + (siblings.indexOf(current) + 1) + ')' + (path ? ' > ' + path : '');
    if (current !== node) {
      if (current.id) candidates.push('#' + escapeId(current.id) + ' > ' + path.split(' > ').slice(1).join(' > '));
      for (const name of ['data-panel', 'data-rpen-plus']) if (current.hasAttribute(name)) candidates.push(tag + '[' + name + '=' + quote(current.getAttribute(name)) + '] > ' + path.split(' > ').slice(1).join(' > '));
      if (tag === 'dialog' && current.getAttribute('aria-label')) candidates.push('dialog[aria-label=' + quote(current.getAttribute('aria-label')) + '] > ' + path.split(' > ').slice(1).join(' > '));
    }
    current = current.parentElement;
  }
  candidates.push(path);
  const selector = candidates.find(unique);
  return selector ? { selector, label: labelOf(node) || node.localName, tag: node.tagName, text: labelOf(node) } : null;
}
export function resolveButton(root, selector, descriptor) {
  try {
    const nodes = root.querySelectorAll(selector);
    if (nodes.length !== 1) return null;
    const node = nodes[0];
    if (!matchesButton(node) || !node.isConnected || node.tagName !== descriptor.tag || labelOf(node) !== descriptor.text ||
        node.disabled || node.matches(':disabled') || node.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') || !node.getClientRects().length) return null;
    const view = node.ownerDocument?.defaultView;
    for (let current = node; current; current = current.parentElement) {
      const style = view?.getComputedStyle?.(current);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse' || style?.opacity === '0') return null;
    }
    return node;
  } catch { return null; }
}
export function buttonShortcutConflict(settings, preferences, selector, shortcut, bindings) {
  const key = normalize(shortcut); if (!key) return '';
  for (const [name, value] of Object.entries(effectiveHostShortcuts(preferences))) if (normalize(value) === key) return '与编辑器快捷键“' + name + '”冲突';
  for (const [name, label] of Object.entries(SHORTCUT_LABELS)) if (settings.get(SHORTCUT_FEATURES[name]) && normalize(settings.value(name)) === key) return '与 RPEN++“' + label + '”冲突';
  if (settings.get('batch-shortcuts')) {
    let batch; try { batch = JSON.parse(settings.value('batchShortcutBindings') || '{}'); } catch { batch = {}; }
    for (const [name, value] of Object.entries(batch ?? {})) if (normalize(value) === key) return '与批量操作“' + name + '”冲突';
  }
  for (const [other, binding] of Object.entries(bindings)) if (other !== selector && normalize(binding.shortcut) === key) return '与按钮“' + binding.label + '”冲突';
  return '';
}
export function installButtonShortcuts(api, settings) {
  let disposed = false, active = null, cancelPicker = null;
  const cleanups = [];
  const make = (tag, content) => { const node = document.createElement(tag); if (content) node.textContent = content; if (tag === 'button') node.type = 'button'; return node; };
  const open = target => {
    if (disposed) return;
    cancelPicker?.();
    if (active) { active.dialog.focus(); return; }
    const descriptors = new Map();
    for (const node of document.querySelectorAll(BUTTON_SELECTOR)) {
      if (node.closest('[data-rpen-plus="button-shortcuts"]')) continue;
      const item = describeButton(node); if (item) descriptors.set(item.selector, item);
    }
    for (const [selector, item] of Object.entries(readBindings(settings))) if (!descriptors.has(selector)) descriptors.set(selector, { selector, ...item });
    const dialog = make('dialog'); dialog.dataset.modInteractive = ''; dialog.dataset.rpenPlus = 'button-shortcuts';
    dialog.setAttribute('aria-label', 'RPEN++ 按钮快捷键');
    const style = make('style'); style.textContent = '[data-rpen-plus="button-shortcuts"]{box-sizing:border-box;width:min(940px,calc(100vw - 40px));max-height:85vh;overflow:auto;padding:24px}[data-rpen-plus="button-shortcuts"] .button-shortcut-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}[data-rpen-plus="button-shortcuts"] .button-shortcut-row[hidden]{display:none}[data-rpen-plus="button-shortcuts"] .button-shortcut-row label{flex:1 1 220px;overflow-wrap:anywhere}[data-rpen-plus="button-shortcuts"] input{min-width:120px}[data-rpen-plus="button-shortcuts"] small{flex-basis:100%;overflow-wrap:anywhere}';
    const notice = make('p', '所有按钮默认不绑定。可绑定当前页面的原生按钮、输入按钮及 role=button。兼容性无法保证：界面升级、按钮文字或状态变化后可能失效，请重新选择。弹窗、文本输入和主页中不执行绑定。'); notice.title = '自定义按钮快捷键兼容性无法保证';
    const search = make('input'); search.type = 'search'; search.placeholder = '搜索按钮名称或选择器'; search.setAttribute('aria-label', '搜索按钮');
    const pick = make('button', '在页面上选择按钮'), list = make('div'), status = make('p'), close = make('button', '关闭');
    status.setAttribute('role', 'status'); dialog.append(style, make('h2', '按钮快捷键'), notice, search, pick, list, status, close);
    let recording = null, closed = false;
    const listeners = [], rows = new Map();
    const listen = (node, type, fn, options) => { node.addEventListener(type, fn, options); listeners.push(() => node.removeEventListener(type, fn, options)); };
    const stopRecording = () => { if (recording) { recording.input.readOnly = false; recording.record.textContent = '录制'; recording = null; } };
    const owner = { dialog, dispose() { if (closed) return; closed = true; stopRecording(); for (const off of listeners.splice(0)) off(); if (active === owner) active = null; if (dialog.open) dialog.close(); dialog.remove(); } };
    active = owner;
    const save = (descriptor, input, value) => {
      try {
        const parsed = parseShortcut(value); if (parsed.error) throw Error(parsed.error);
        const map = readBindings(settings), error = buttonShortcutConflict(settings, api.editor.preferences, descriptor.selector, parsed.value, map);
        if (error) throw Error(error);
        if (parsed.value) { const { selector, ...item } = descriptor; map[selector] = { ...item, shortcut: parsed.value }; } else delete map[descriptor.selector];
        const valid = validateButtonBindings(map); settings.setValue(SETTING, JSON.stringify(valid)); input.value = parsed.value; input.setCustomValidity(''); status.textContent = '已保存';
      } catch (error) { input.setCustomValidity(error.message); status.textContent = error.message; }
    };
    const refresh = () => { const map = readBindings(settings); for (const [selector, row] of rows) { if (recording?.input !== row.input) row.input.value = map[selector]?.shortcut ?? ''; row.message.textContent = map[selector] ? buttonShortcutConflict(settings, api.editor.preferences, selector, map[selector].shortcut, map) : ''; } };
    owner.refresh = refresh;
    for (const descriptor of descriptors.values()) {
      const row = make('div'); row.className = 'button-shortcut-row';
      const label = make('label', descriptor.label), input = make('input'), record = make('button', '录制'), reset = make('button', '清空'), message = make('small');
      label.title = descriptor.selector; input.type = 'text'; input.placeholder = '未绑定'; input.setAttribute('aria-label', descriptor.label + ' 快捷键'); row.append(label, input, record, reset, message); list.append(row);
      const state = { input, record }; rows.set(descriptor.selector, { ...state, row, message });
      listen(input, 'change', () => save(descriptor, input, input.value)); listen(input, 'input', () => input.setCustomValidity(''));
      listen(record, 'click', () => { if (recording?.input === input) { stopRecording(); return; } stopRecording(); recording = { ...state, descriptor }; input.readOnly = true; record.textContent = '取消录制'; status.textContent = '请按快捷键，Esc 取消录制'; input.focus(); });
      listen(reset, 'click', () => { stopRecording(); save(descriptor, input, ''); });
    }
    listen(search, 'input', () => { const query = search.value.trim().toLocaleLowerCase(); for (const [selector, row] of rows) row.row.hidden = !(selector + ' ' + descriptors.get(selector).label).toLocaleLowerCase().includes(query); });
    listen(document, 'keydown', event => {
      if (!recording) return; event.preventDefault(); event.stopImmediatePropagation();
      if (event.key === 'Escape') { stopRecording(); status.textContent = '已取消录制'; return; }
      if (event.repeat || event.isComposing) return;
      const value = shortcutFromEvent(event); if (!normalize(value)) return;
      const state = recording; stopRecording(); save(state.descriptor, state.input, value);
    }, true);
    listen(dialog, 'cancel', event => { if (recording) { event.preventDefault(); stopRecording(); } });
    listen(dialog, 'close', () => owner.dispose()); listen(close, 'click', () => owner.dispose());
    listen(pick, 'click', () => {
      owner.dispose();
      const hint = make('div', '请点击要绑定的按钮（不会执行按钮操作）；Esc 取消'); hint.setAttribute('role', 'status'); hint.dataset.rpenPlus = 'button-shortcut-picker'; hint.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:16px;background:#202028;color:white;pointer-events:none;border:2px solid #8cf;';
      document.body.append(hint);
      const pointerTypes=['pointerdown','pointerup','pointermove','mousedown','mouseup','dblclick','contextmenu'];const blockPointer=event=>{event.preventDefault();event.stopImmediatePropagation();};for(const type of pointerTypes)window.addEventListener(type,blockPointer,true);
       const finish = () => {for(const type of pointerTypes)window.removeEventListener(type,blockPointer,true); document.removeEventListener('click', click, true); document.removeEventListener('keydown', keydown, true); hint.remove(); cancelPicker = null; };
      const click = event => { event.preventDefault(); event.stopImmediatePropagation(); const node = event.target?.closest?.(BUTTON_SELECTOR), descriptor = node && describeButton(node); finish(); open(descriptor ? { selector: descriptor.selector } : undefined); if (!descriptor) api.notify('未选中可定位的按钮，请重试。', 'error'); };
      const keydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(); open(); } };
      cancelPicker = finish; document.addEventListener('click', click, true); document.addEventListener('keydown', keydown, true);
    });
    api.mount(dialog, document.body); refresh();
    try { dialog.showModal(); const row = rows.get(target?.selector); if (row) { row.row.scrollIntoView?.({ block: 'center' }); row.input.focus(); } else search.focus(); } catch (error) { owner.dispose(); throw error; }
  };
  cleanups.push(api.hook('input:before', payload => {
    const event = payload.event, editor = api.editor;
    if(cancelPicker&&['pointerdown','pointerup','pointermove','mousedown','mouseup','dblclick','contextmenu'].includes(event?.type)){payload.handled=true;event.preventDefault();return;}
    if (disposed || cancelPicker || payload.handled || event?.type !== 'keydown' || event.repeat || event.isComposing || event.defaultPrevented || editor.home || !editor.hasDocument || editor.locked || editor.session?.locked || globalThis.rpenMods?.runtime?.locks?.size) return;
    if (event.target?.closest?.(TEXT_TARGET) || document.activeElement?.closest?.(TEXT_TARGET) || document.querySelector('dialog[open],[aria-modal="true"]')) return;
    const key = shortcutFromEvent(event), bindings = readBindings(settings);
    for (const [selector, binding] of Object.entries(bindings)) {
      if (binding.shortcut !== key || buttonShortcutConflict(settings, editor.preferences, selector, key, bindings)) continue;
      const node = resolveButton(document, selector, binding); if (!node) continue;
      node.click(); payload.handled = true; event.preventDefault(); return;
    }
  }, 10));
  cleanups.push(settings.onChange(() => active?.refresh()));
  cleanups.push(api.commands.register({ id: 'button-shortcuts-config', title: 'RPEN++：按钮快捷键设置', run: open }));
  cleanups.push(api.on('mod:' + api.id + ':button-shortcuts:open', open));
  return () => { if (disposed) return; disposed = true; cancelPicker?.(); active?.dispose(); for (const off of cleanups.splice(0).reverse()) off(); };
}
