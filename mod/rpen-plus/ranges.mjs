import{drawDenseTimeline}from'./grid-timeline.mjs';
import{drawDenseNoise}from'./grid-noise.mjs';
import{generateCurveNotes}from'./curve-generator.mjs';
import{parseBeat}from'@rpen/core/beat.mjs';
const MAX_GRID = Number.MAX_SAFE_INTEGER;
const EXTRA_RATES = [1 / 64, 1 / 32, 1 / 16, 1 / 8, 4, 8, 16, 32];
function persist(settings, key, value) {
  if (settings.value(key) !== value) settings.setValue(key, value);
}
function bounded(value, fallback) {
  if (value === '' || value == null) return fallback;
  const number = Number(value);
  if(!Number.isFinite(number)||number<2||number>MAX_GRID)throw Error("横线数量须不小于 2，且在有效整数范围内");return number;
}
function restoreAttribute(node, key, value) {
  if (value == null) node.removeAttribute(key); else node.setAttribute(key, value);
}
export function installTimeZoom(api, settings) {
  const select = globalThis.document?.querySelector('#rate'), audio = api.editor?.audio;
  if (!select || typeof audio?.setRate !== 'function') throw new Error("未找到播放倍速控件（#rate），扩展倍速未生效");
  const originalValue = select.value, originalRate = audio.rate;
  const added = [], existing = new Set([...select.options].map(option => Number(option.value)));
  for (const rate of EXTRA_RATES) {
    if (existing.has(rate)) continue;
    const option = select.ownerDocument.createElement('option');
    option.value = String(rate); option.textContent = String(rate); added.push(option);
    const before = [...select.options].find(item => Number(item.value) > rate);
    select.insertBefore(option, before ?? null);
  }
  const supported = new Set([...select.options].map(option => Number(option.value)));
  let current = Number(originalValue), disposed = false;
  const apply = rate => {
    if (!supported.has(rate)) return false;
    const previous = audio.rate;
    try { audio.setRate(rate); current = rate; select.value = String(rate); return true; }
    catch (error) {
      try { audio.setRate(previous); } catch { audio.rate = previous; }
      select.value = String(current);
      api.notify?.(`当前音频环境不支持 ${rate} 倍速，已回退：${error.message}`, 'warning');
      return false;
    }
  };
  const change = event => {
    event.stopImmediatePropagation();
    if (apply(Number(select.value))) persist(settings, 'playbackRate', current);
  };
  select.addEventListener('change', change, true);
  const saved = Number(settings.value('playbackRate'));
  if (supported.has(saved)) apply(saved);
  persist(settings, 'playbackRate', current);
  return () => {
    if (disposed) return; disposed = true;
    select.removeEventListener('change', change, true);
    try { audio.setRate(originalRate); }
    catch (error) { api.notify?.(`恢复播放速度失败：${error.message}`, 'warning'); }
    for (const option of added) option.remove();
    select.value = originalValue;
  };
}
function thinGridStrokes(context, run) {
  if (!context) return run();
  const keys = ['beginPath', 'moveTo', 'lineTo', 'stroke'];
  const descriptors = keys.map(key => [key, Object.getOwnPropertyDescriptor(context, key)]);
  const original = Object.fromEntries(keys.map(key => [key, context[key]]));
  let path = [], simple = true;
  const seen = new Set();
  try {
    context.beginPath = function(...args) { path = []; simple = true; return original.beginPath.apply(this, args); };
    context.moveTo = function(x, y) { if (path.length) simple = false; path.push([x, y]); return original.moveTo.call(this, x, y); };
    context.lineTo = function(x, y) { path.push([x, y]); return original.lineTo.call(this, x, y); };
    context.stroke = function(...args) {
      const style = String(this.strokeStyle).toLowerCase();
      if (!args.length && simple && path.length === 2 && path[0][0] === path[1][0]
          && (style === '#555555' || style === '#71767c35' || style === 'rgba(113, 118, 124, 0.208)')) {
        const key = `${Math.round(path[0][0] / 2)}:${path[0][1]}:${path[1][1]}`;
        if (seen.has(key)) return;
        seen.add(key);
      }
      return original.stroke.apply(this, args);
    };
    return run();
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(context, key, descriptor); else delete context[key];
    }
  }
}
export function installGridLines(api, settings) {
  const input = globalThis.document?.querySelector('#grid-count'), editor = api.editor, timeline = editor?.timeline;
  if (!input || !timeline || typeof api.patch !== 'function') throw new Error("未找到时间轴网格控件，扩展横线数量未生效");
  const originalCount = timeline.gridCount, originalValue = input.value;
  const originalMax = input.getAttribute('max'), originalMin = input.getAttribute('min');
  const divisionInput = globalThis.document?.querySelector('#division');
  if (!divisionInput) throw new Error('未找到时间轴横线数量控件（#division）');
  const originalDivision = timeline.division, originalDivisionValue = divisionInput.value;
  const divisionAttributes = ['min', 'max', 'step'].map(key => [key, divisionInput.getAttribute(key)]);
  const sessionDivisions = new Map();
  if (editor.session) sessionDivisions.set(editor.session, editor.session.division);
  const disposers = [];
  let disposed = false, applying = false, applyingDivision = false;
  const preserveDraft = (node, valid) => globalThis.document?.activeElement === node || node.value === '' || !valid(Number(node.value));
  const validDivision = count => Number.isSafeInteger(count) && count >= 1;
  const validGrid = count => Number.isFinite(count) && count >= 2 && count <= MAX_GRID;
  const applyDivision = (value, restoring = false) => {
    const count = Number(value);
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('横线数量须为不小于 1 的安全整数');
    const session = editor.session, previous = timeline.division, previousValue = divisionInput.value;
    const previousSession = session?.division, previousSaved = settings.value('divisionCount');
    if (session && !sessionDivisions.has(session)) sessionDivisions.set(session, previousSession);
    applyingDivision = true;
    try {
      timeline.division = count;
      if (session) session.division = count;
      if (!restoring || !preserveDraft(divisionInput, validDivision)) divisionInput.value = String(count);
      persist(settings, 'divisionCount', count);
      editor.invalidate?.();
    } catch (error) {
      timeline.division = previous;
      if (session) session.division = previousSession;
      divisionInput.value = previousValue;
      try { persist(settings, 'divisionCount', previousSaved); } catch {}
      throw error;
    } finally { applyingDivision = false; }
  };
  const divisionChange = event => {
    event.stopImmediatePropagation();
    try { applyDivision(divisionInput.value); divisionInput.setCustomValidity(''); }
    catch (error) { divisionInput.value = String(timeline.division); api.notify?.(error.message, 'error'); }
  };
  const syncDivision = () => {
    if (disposed || applyingDivision) return;
    const saved = Number(settings.value('divisionCount'));
    if (validDivision(saved)) applyDivision(saved, true);
  };
  const restoreSaved = () => {
    if (disposed || applying || applyingDivision) return;
    try {
      const division = Number(settings.value('divisionCount'));
      if (validDivision(division) &&
          (timeline.division !== division || (editor.session && editor.session.division !== division))) syncDivision();
      const count = Number(settings.value('gridCount'));
      if (validGrid(count) && timeline.gridCount !== count) sync('gridCount');
    } catch (error) { api.notify?.(error.message, 'error'); }
  };
  const restoreDivision = () => {
    divisionInput.removeEventListener('change', divisionChange, true);
    for (const [key, value] of divisionAttributes) restoreAttribute(divisionInput, key, value);
    for (const [session, value] of sessionDivisions) session.division = value;
    timeline.division = originalDivision; divisionInput.value = originalDivisionValue;
  };
  const apply = (value, restoring = false) => {
    const count = bounded(value, bounded(timeline.gridCount, 11));
    timeline.gridCount = count;
    if (!restoring || !preserveDraft(input, validGrid)) input.value = String(count);
    persist(settings, 'gridCount', count); editor.invalidate?.();
  };
  const change = event => {
    event.stopImmediatePropagation();try{apply(input.value);input.setCustomValidity('');}catch(error){input.value=String(timeline.gridCount);api.notify(error.message,'error');}
  };
  const sync = key => {
    if (key === 'divisionCount' || key === undefined) syncDivision();
    if (disposed || applying || (key !== 'gridCount' && key !== undefined)) return;
    applying = true;
    try { const saved=Number(settings.value('gridCount'));if(validGrid(saved))apply(saved, true); } finally { applying = false; }
  };
  try {
    input.setAttribute('min', '2'); input.removeAttribute('max');
    input.addEventListener('change', change, true);
    divisionInput.setAttribute('min', '1'); divisionInput.setAttribute('step', '1'); divisionInput.removeAttribute('max');
    divisionInput.addEventListener('change', divisionChange, true);
    if (typeof api.on === 'function') {
      disposers.push(api.on('editor:chart', restoreSaved));
      disposers.push(api.on('editor:state', restoreSaved));
    }
    if (typeof api.onFrame === 'function') disposers.push(api.onFrame(restoreSaved));
    const patchDraw = (target, key, contextFor) => {
      if (typeof target?.[key] !== 'function') return;
      disposers.push(api.patch(target, key, original => function(...args) {
        return thinGridStrokes(contextFor.call(this, args), () => original.apply(this, args));
      }));
    };
    disposers.push(api.patch(timeline,'draw',original=>function(...args){return this.gridCount>10000?drawDenseTimeline.apply(this,args):original.apply(this,args);}));
    if(typeof editor.noiseEditor?.drawTimeline==='function')disposers.push(api.patch(editor.noiseEditor,'drawTimeline',original=>function(...args){return timeline.gridCount>10000||timeline.division>10000?drawDenseNoise.apply(this,args):original.apply(this,args);}));
    for (const key of ['grid', 'gridForLine']) {
      if (typeof timeline[key] !== 'function') continue;
      disposers.push(api.patch(timeline, key, original => function(...args) {
        const actual = this.division;
        if (actual <= 10000) return original.apply(this, args);
        this.division = 10000;
        try { return original.apply(this, args); }
        finally { this.division = actual; }
      }));
    }
    const generate=document.querySelector('#curve-generate');if(generate){const onGenerate=event=>{if(timeline.division<=100)return;const custom=document.querySelector('[data-rpen-plus=custom-curve] input[type=checkbox]');if(custom?.checked)return;event.preventDefault();event.stopImmediatePropagation();try{const value=id=>document.querySelector('#'+id).value,s=editor.session;const notes=generateCurveNotes({startTime:parseBeat(value('curve-start-time')),endTime:parseBeat(value('curve-end-time')),startX:Number(value('curve-start-x')),endX:Number(value('curve-end-x')),type:Number(value('curve-type')),density:Number(value('curve-density')),division:timeline.division,easingType:Number(value('curve-easing')),noteDefaults:s.noteDefaults});if(!notes.length)throw Error('当前范围没有中间音符');s.insertNotes(notes,'曲线音符');document.querySelector('#curve-cancel').click();}catch(error){api.notify(error.message,'error');}};generate.addEventListener('click',onGenerate,true);disposers.push(()=>generate.removeEventListener('click',onGenerate,true));}
    if (typeof settings.onChange === 'function') disposers.push(settings.onChange(sync));
    sync();
  } catch (error) {
    disposed = true;
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') dispose();
    input.removeEventListener('change', change, true);
    restoreAttribute(input, 'max', originalMax); restoreAttribute(input, 'min', originalMin);
    timeline.gridCount = originalCount; input.value = originalValue;
    restoreDivision();
    throw error;
  }
  return () => {
    if (disposed) return; disposed = true;
    input.removeEventListener('change', change, true);
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') dispose();
    restoreAttribute(input, 'max', originalMax); restoreAttribute(input, 'min', originalMin);
    timeline.gridCount = originalCount; input.value = originalValue;
    restoreDivision(); editor.invalidate?.();
  };
}
