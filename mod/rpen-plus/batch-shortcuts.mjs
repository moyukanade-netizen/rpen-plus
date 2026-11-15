import{effectiveHostShortcuts}from'./host-shortcuts.mjs';
import{SHORTCUT_LABELS,SHORTCUT_FEATURES,focusShortcutControl,openHostShortcut}from'./tool-shortcuts.mjs';
import { parseShortcut } from '@rpen/core/shortcut-spec.mjs';
import { shortcutFromEvent } from '@rpen/ui/mod-runtime.mjs';
const SETTING = 'batchShortcutBindings';
const TEXT_TARGET = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
const KNOWN_SHORTCUTS = Object.keys(SHORTCUT_LABELS);
const normalized = value => typeof value === 'string' ? parseShortcut(value).value ?? '' : '';
function readBindings(settings) {
  try {
    const value = JSON.parse(settings.value(SETTING) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([action, key]) => typeof key === 'string'));
  } catch { return {}; }
}
function actions() {
  const select = document.querySelector('#batch-action');
  return [...(select?.options ?? [])].filter(option => option.value && !option.disabled && !option.closest('optgroup[disabled]'));
}
function selected(session) {
  if (session.largeDocument?.logicalSelection) return true;
  if (session.multiLineActive) {
    const map = session.multiLineMode === 'events' ? session.multiEventSelection : session.multiLineSelection;
    if ([...(map?.values?.() ?? [])].some(selection => selection.size > 0)) return true;
  }
  return (session.selection?.size ?? 0) > 0 || (session.eventSelection?.size ?? 0) > 0;
}
function button(text) {
  const node = document.createElement('button'); node.type = 'button'; node.textContent = text; return node;
}
export function installBatchShortcuts(api, settings) {
  let disposed = false, active = null, bindings = readBindings(settings);
  const hooks = [], cleanups = [];
  const actionLabel = action => actions().find(option => option.value === action)?.textContent?.trim() || action;
  const conflicts = (action, shortcut, map) => {
    const key = normalized(shortcut), found = []; if (!key) return found;
    for (const [name, value] of Object.entries(effectiveHostShortcuts(api.editor.preferences))) if (normalized(value) === key) found.push({kind:'host',key:name,label:'编辑器：'+name});
    for (const name of KNOWN_SHORTCUTS) if (settings.get(SHORTCUT_FEATURES[name]) && normalized(settings.value(name)) === key) found.push({kind:'internal',key:name,label:'RPEN++：'+SHORTCUT_LABELS[name]});
    for (const [name, value] of Object.entries(map)) if (name !== action && normalized(value) === key) found.push({kind:'batch',key:name,label:'批量操作：'+actionLabel(name)});
    return found;
  };
  const conflict = (action, shortcut, map) => conflicts(action, shortcut, map).map(hit=>'与“'+hit.label+'”冲突').join('；');
  const run = action => {
    const editor = api.editor, session = editor.session;
    if (disposed || !session || editor.home || editor.hasDocument === false || !selected(session)) return false;
    const select = document.querySelector('#batch-action'), execute = document.querySelector('#batch-run');
    if (!select || !execute || select.disabled || execute.disabled || !actions().some(option => option.value === action)) return false;
    const previous = select.value;
    try {
      select.value = action;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      if (editor.session === session && !execute.disabled) execute.click();
    } finally {
      select.value = previous;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  };
  const rebind = () => {
    for (const off of hooks.splice(0)) off();
    bindings = readBindings(settings);
    for (const [action, value] of Object.entries(bindings)) {
      if (!normalized(value)) continue;
      hooks.push(api.hook('input:before', payload => {
        const event = payload.event;
        if (disposed || payload.handled || event?.type !== 'keydown' || event.repeat || event.isComposing || event.defaultPrevented) return;
        if (event.target?.closest?.(TEXT_TARGET) || document.activeElement?.closest?.(TEXT_TARGET) || document.querySelector('dialog[open],[aria-modal="true"]')) return;
        const current = readBindings(settings), key = normalized(current[action]);
        if (!key || shortcutFromEvent(event) !== key || conflict(action, key, current)) return;
        if (run(action)) { payload.handled = true; event.preventDefault(); }
      }, 100));
    }
  };
  const open = (target) => {
    if (disposed) return;
    if (active) { if(target?.action)active.focus(target.action);else active.dialog.focus(); return; }
    const dialog = document.createElement('dialog');
    dialog.dataset.modInteractive = ''; dialog.dataset.rpenPlus = 'batch-shortcuts';
    dialog.setAttribute('aria-label', 'RPEN++ 批量操作快捷键');
    dialog.style.cssText = 'box-sizing:border-box;width:min(880px,calc(100vw - 40px));max-width:880px;max-height:85vh;overflow:auto;padding:24px;';
    const heading = document.createElement('h2'); heading.textContent = '批量操作快捷键';
    const hint = document.createElement('p'); hint.textContent = '所有操作默认不绑定。可输入单键或 Ctrl／Alt／Shift 组合键，也可点击录制。仅对当前选区执行原生批量操作。';
    const list = document.createElement('div'); list.style.cssText = 'display:grid;gap:12px;';
    const status = document.createElement('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const close = button('关闭');
    dialog.append(heading, hint, list, status, close);
    const listeners = [], rows = new Map(); let recording = null, closed = false;
    const listen = (target, type, fn, options) => { target.addEventListener(type, fn, options); listeners.push(() => target.removeEventListener(type, fn, options)); };
    const stopRecording = () => {
      if (recording) { recording.record.textContent = '录制'; recording.input.readOnly = false; recording = null; }
    };
    const owner = { dialog, dispose: () => {
      if (closed) return; closed = true; stopRecording();
      for (const off of listeners.splice(0).reverse()) off();
      if (active === owner) active = null;
      if (dialog.open) dialog.close(); dialog.remove();
    } };
    active = owner;
    const focus = action => {stopRecording();const row=rows.get(action);if(!focusShortcutControl(row?.input,row?.root))api.notify('未找到批量操作“'+actionLabel(action)+'”的快捷键设置行。','error');};
    const showConflicts = (action, value, current, box) => {
      box.replaceChildren();
      for(const hit of conflicts(action,value,current)){
        const link=button(hit.label);link.style.cssText='border:0;background:transparent;color:inherit;text-decoration:underline;cursor:pointer;padding:0 3px;';
        link.onclick=()=>{if(hit.kind==='batch')focus(hit.key);else{owner.dispose();if(hit.kind==='host')openHostShortcut(api,hit.key);else api.emit('settings:open',{key:hit.key});}};
        box.append(document.createTextNode('与“'),link,document.createTextNode('”冲突；'));
      }
    };
    const refresh = () => { const current = readBindings(settings); for (const [action, row] of rows) {row.input.value = current[action] ?? '';showConflicts(action,current[action],current,row.message);} };
    const save = (action, input, value) => {
      try {
        const parsed = parseShortcut(value); if (parsed.error) throw Error(parsed.error);
        const current = readBindings(settings), error = conflict(action, parsed.value, current);
        if (error) {showConflicts(action,parsed.value,current,status);input.setCustomValidity(error+'，请更换按键');return;}
        if (parsed.value) current[action] = parsed.value; else delete current[action];
        settings.setValue(SETTING, JSON.stringify(current));
        input.value = parsed.value; input.setCustomValidity(''); status.textContent = '已保存';
      } catch (error) { input.setCustomValidity(error.message); status.textContent = error.message; }
    };
    for (const option of actions()) {
      if (rows.has(option.value)) continue;
      const action = option.value, row = document.createElement('div'), label = document.createElement('label'), input = document.createElement('input'), record = button('录制'), reset = button('重置');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;';
      label.textContent = option.textContent?.trim() || action; label.title = option.title || action; label.style.cssText = 'flex:1 1 200px;min-width:160px;';
      input.type = 'text'; input.placeholder = '未绑定'; input.setAttribute('aria-label', label.textContent + ' 快捷键'); input.style.cssText = 'flex:1 1 240px;min-width:140px;';
      reset.title = '恢复默认（清空绑定）'; row.append(label, input, record, reset); list.append(row);
      const message=document.createElement('small');message.style.cssText='flex-basis:100%;';row.append(message);
      const state = { input, record, action, root:row, message }; rows.set(action, state);
      listen(input, 'change', () => save(action, input, input.value));
      listen(input, 'input', () => input.setCustomValidity(''));
      listen(record, 'click', () => {
        if (recording === state) { stopRecording(); status.textContent = ''; return; }
        stopRecording(); recording = state; input.readOnly = true; record.textContent = '取消录制'; status.textContent = '请按快捷键，Esc 取消录制'; input.focus();
      });
      listen(reset, 'click', () => { stopRecording(); save(action, input, ''); });
    }
    if (!rows.size) { const empty = document.createElement('p'); empty.textContent = '当前没有可绑定的原生批量操作。'; list.append(empty); }
    listen(document, 'keydown', event => {
      if (!recording || active !== owner) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.key === 'Escape') { stopRecording(); status.textContent = '已取消录制'; return; }
      if (event.repeat || event.isComposing) return;
      const key = shortcutFromEvent(event); if (!key) return;
      const state = recording; stopRecording(); save(state.action, state.input, key);
    }, true);
    listen(dialog, 'cancel', event => { if (recording) { event.preventDefault(); stopRecording(); status.textContent = '已取消录制'; } });
    listen(dialog, 'close', () => owner.dispose()); listen(close, 'click', () => owner.dispose());
    owner.refresh = refresh;owner.focus=focus;
    api.mount(dialog, document.body); refresh();
    try { dialog.showModal(); if(target?.action)focus(target.action);else close.focus(); } catch (error) { owner.dispose(); throw error; }
  };
  rebind();
  cleanups.push(settings.onChange(key => { if (key === SETTING) rebind(); active?.refresh(); }));
  cleanups.push(api.commands.register({ id: 'batch-shortcuts-config', title: 'RPEN++：批量操作快捷键设置', run: open }));
  cleanups.push(api.on('mod:' + api.id + ':batch-shortcuts:open', open));
  return () => {
    if (disposed) return; disposed = true; active?.dispose();
    for (const off of hooks.splice(0).reverse()) off();
    for (const off of cleanups.splice(0).reverse()) off();
  };
}
