const MAX_LINES = 10000;
const clone = value => structuredClone(value);
export function installNewChart(api, settings) {
  const doc = globalThis.document, editor = api.editor;
  if (!doc || !editor || !doc.querySelector('#new')) return () => {};
  const disposers = [];
  let disposed = false, bypass = false, pending = null, dialog = null;
  const enabled = () => settings.get('new-chart');
  const listen = (target, type, callback, options) => {
    target?.addEventListener(type, callback, options);
    disposers.push(() => target?.removeEventListener(type, callback, options));
  };
  const report = error => editor.notify?.(`新建谱面失败：${error.message ?? error}`, 'error');
  const cancelPending = () => {
    if (pending?.timer) clearTimeout(pending.timer);
    pending = null;
  };
  const closeDialog = () => {
    const previous = dialog; dialog = null;
    if (previous?.open) previous.close();
    previous?.remove();
  };
  const nativeBlank = chart => chart?.META?.name === '未命名谱面'
    && !chart.META.song && !chart.META.background && chart.META.offset === 0
    && chart.BPMList?.length === 1 && chart.BPMList[0].bpm === 120
    && chart.judgeLineList?.length === 1 && chart.judgeLineList[0].Name === 'Line 1'
    && !chart.judgeLineList[0].notes?.length && !chart.blockAreaList?.length;
  const importFile = (selector, file) => {
    if (!file) return;
    const input = doc.querySelector(selector);
    if (!input) throw Error("未找到音频或背景导入控件");
    const transfer = new DataTransfer(); transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const applyIfCreated = () => {
    const request = pending;
    if (!request || disposed || editor.session === request.before) return;
    cancelPending();
    if (!enabled() || editor.chartName !== 'chart.json' || !nativeBlank(editor.chart)) return;
    try {
      const { values, music, background } = request;
      if (Object.keys(values).length) {
        const chart = editor.chart;
        const next = { ...chart, META: { ...chart.META } };
        if ('name' in values) next.META.name = values.name;
        for(const key of ['composer','charter','illustration'])if(key in values)next.META[key]=values[key];
        if ('offset' in values) next.META.offset = values.offset;
        if ('bpm' in values) next.BPMList = [{ ...chart.BPMList[0], bpm: values.bpm }];
        if ('lines' in values) {
          next.judgeLineList = Array.from({ length: values.lines }, (_, index) => ({
            ...clone(chart.judgeLineList[0]), Name: `Line ${index + 1}`,
          }));
        }
        editor.commit('新建谱面初始化', next);
      }
      importFile('#music-input', music);
      importFile('#background-input', background);
    } catch (error) { report(error); }
  };
  const runNative = (values, music, background) => {
    closeDialog(); cancelPending();
    pending = { before: editor.session, values, music, background, accepted: false };
    pending.timer = setTimeout(cancelPending, 120000);
    bypass = true;
    try { doc.querySelector('#new').click(); }
    catch (error) { cancelPending(); report(error); }
    finally { bypass = false; }
    applyIfCreated();
    queueMicrotask(applyIfCreated);
  };
  const openDialog = () => {
    if (dialog?.open) { dialog.querySelector('input')?.focus(); return; }
    cancelPending(); closeDialog();
    const modal = doc.createElement('dialog'); dialog = modal;
    modal.className = 'rpen-plus-new-chart';
    modal.style.cssText = 'width:min(460px,90vw);max-height:85vh;overflow:auto;padding:24px;border:1px solid #667085;border-radius:12px;background:var(--panel-bg,#20242d);color:inherit';
    modal.setAttribute('aria-label', '新建谱面');
    const heading = doc.createElement('h2'); heading.textContent = '新建谱面';
    const hint = doc.createElement('p'); hint.textContent = "各项均可留空，留空时使用编辑器默认值；Offset 单位为毫秒。";
    const form = doc.createElement('form'); form.noValidate = true;
    const fields = {};
    const field = (key, title, type, placeholder) => {
      const label = doc.createElement('label'); label.style.cssText = 'display:grid;gap:5px;margin:12px 0';
      const caption = doc.createElement('span'); caption.textContent = title;
      const input = doc.createElement('input'); input.type = type; input.placeholder = placeholder;
      input.name = key; input.setAttribute('aria-label', title); input.style.minWidth = '0';
      if (type === 'number') input.step = key === 'lines' ? '1' : 'any';
      label.append(caption, input); form.append(label); fields[key] = input;
      return input;
    };
    field('name', '谱面名称（可选）', 'text', '未命名谱面');
    field('composer','曲师（可选）','text','留空使用默认值');field('charter','谱师（可选）','text','留空使用默认值');field('illustration','画师（可选）','text','留空使用默认值');
    field('bpm', 'BPM（可选）', 'number', '120');
    field('offset', 'Offset / ms（可选）', 'number', '0');
    field('lines', '初始判定线数量（可选）', 'number', '1');
    fields.bpm.min = '0'; fields.lines.min = '1'; fields.lines.max = String(MAX_LINES);
    if (typeof globalThis.DataTransfer === 'function') {
      if (doc.querySelector('#music-input')) field('music', '音频（可选）', 'file', '').accept = doc.querySelector('#music-input').accept || 'audio/*';
      if (doc.querySelector('#background-input')) field('background', '背景（可选）', 'file', '').accept = doc.querySelector('#background-input').accept || 'image/*';
    }
    const error = doc.createElement('p'); error.setAttribute('role', 'alert'); error.style.color = '#ff8b8b';
    const actions = doc.createElement('div'); actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:18px';
    const cancel = doc.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消';
    const submit = doc.createElement('button'); submit.type = 'submit'; submit.textContent = '新建';
    actions.append(cancel, submit); form.append(error, actions); modal.append(heading, hint, form); doc.body.append(modal);
    cancel.addEventListener('click', closeDialog);
    modal.addEventListener('close', () => { if (dialog === modal) dialog = null; modal.remove(); }, { once: true });
    form.addEventListener('submit', event => {
      event.preventDefault(); error.textContent = '';
      try {
        const values = {};
        const name = fields.name.value.trim(); if (name) values.name = name;
        for(const key of ['composer','charter','illustration']){const value=fields[key].value.trim();if(value)values[key]=value;}
        for (const key of ['bpm', 'offset', 'lines']) {
          const input = fields[key], text = input.value.trim();
          if (input.validity.badInput) { input.focus(); throw Error('请填写有效数字，或将该项留空'); }
          if (!text) continue;
          const value = Number(text);
          if (!Number.isFinite(value)) { input.focus(); throw Error("请填写有效数字"); }
          if (key === 'bpm' && value <= 0) { input.focus(); throw Error('BPM 必须大于 0'); }
          if (key === 'lines' && (!Number.isInteger(value) || value < 1 || value > MAX_LINES)) {
            input.focus(); throw Error(`初始判定线数量须为 1～${MAX_LINES} 的整数`);
          }
          values[key] = value;
        }
        runNative(values, fields.music?.files?.[0], fields.background?.files?.[0]);
      } catch (failure) { error.textContent = failure.message ?? String(failure); }
    });
    modal.showModal(); fields.name.focus();
  };
  listen(doc, 'click', event => {
    const target = event.target?.closest?.('#new,#home-new,#open,#home-open,#recover,#migrate,#home-migrate');
    if (!target) return;
    if (target.id !== 'new' && target.id !== 'home-new') { cancelPending(); return; }
    if (bypass || !enabled()) return;
    event.preventDefault(); event.stopImmediatePropagation(); openDialog();
  }, true);
  const nativeModal = doc.querySelector('#modal');
  listen(doc.querySelector('#modal-apply'), 'click', () => { if (pending) pending.accepted = true; }, true);
  listen(nativeModal, 'close', () => queueMicrotask(() => {
    applyIfCreated();
    if (pending && !pending.accepted) cancelPending();
  }));
  if (typeof api.on === 'function') disposers.push(api.on('editor:chart', applyIfCreated));
  if (typeof settings.onChange === 'function') disposers.push(settings.onChange(() => {
    if (!enabled()) { cancelPending(); closeDialog(); }
  }));
  return () => {
    if (disposed) return;
    disposed = true; cancelPending(); closeDialog();
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') dispose();
  };
}
