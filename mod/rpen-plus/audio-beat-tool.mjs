import { assetPath, resourceReferences } from '@rpen/platform/files.mjs';
import { encodeAudioBeats, planAudioBeats } from './audio-beat-core.mjs';
export function referenceAudioBpm(editor) {
  const points = editor.tempo?.points;
  if (points?.length) {
    const point = points.filter(point => point.beat <= 0).at(-1) ?? points[0];
    const bpm = 60 / point.secondsPerBeat;
    if (Number.isFinite(bpm) && bpm > 0) return bpm;
  }
  const entries = [...(editor.chart?.BPMList ?? [])].sort((a, b) => beat(a.startTime) - beat(b.startTime));
  const bpm = Number(entries[0]?.bpm);
  return Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
}
function beat(value) { return Array.isArray(value) ? Number(value[0]) + Number(value[1]) / Number(value[2]) : Number(value ?? 0); }
export function installAudioBeatTool(api, settings) {
  const e = api.editor, tabs = document.querySelector('.inspector [data-panel="chart"] .action-grid');
  if (!tabs) throw Error('未找到右侧谱面工具区');
  let disposed = false, active = null, baseline = null;
  const node = (tag, text, parent) => { const result = document.createElement(tag); if (text) result.textContent = text; parent?.append(result); return result; };
  const entry = node('button', '音频补白/裁切', tabs); entry.type = 'button'; entry.dataset.rpenPlus = 'audio-beat-tool'; entry.dataset.modInteractive = 'true';
  const style = api.style('.rpp-audio-beats{width:min(600px,92vw);max-height:85vh;overflow:auto;padding:24px;background:var(--rpen-surface,#181b20);color:var(--rpen-text,#eee);border:1px solid #58636b;border-radius:10px}.rpp-audio-beats label{display:flex;justify-content:space-between;gap:16px;margin:14px 0}.rpp-audio-beats input{width:160px}.rpp-audio-beats pre{white-space:pre-wrap;overflow-wrap:anywhere}.rpp-audio-beats [role=alert]{color:#ff9c9c}.rpp-audio-beats footer{display:flex;justify-content:flex-end;gap:10px}.rpp-audio-beats::backdrop{background:#0008}');
  const songName = () => resourceReferences(e.chart, e.assets ?? new Map(), e.chartName).song;
  const writer = () => {
    if (typeof e.writeAsset === 'function') return e.writeAsset.bind(e);
    if (typeof e.agent?.writeAsset === 'function') return e.agent.writeAsset.bind(e.agent);
    throw Error('当前宿主未提供音频资源写入 API');
  };
  entry.onclick = event => {
    event.stopPropagation();
    if (active) { active.dialog.focus(); return; }
    if (e.home || !e.hasDocument || !e.audio?.buffer) { api.notify('请先打开谱面并加载音频','warning'); return; }
    let sourceName, sourceKey, originalBytes;
    try { writer(); sourceName = songName(); sourceKey = assetPath(e.assets ?? new Map(), sourceName, e.chartName); originalBytes = e.assets?.get(sourceKey); if (!sourceKey || !(originalBytes instanceof Uint8Array)) throw Error('找不到原音频资源，无法提供恢复'); }
    catch (error) { api.notify(error.message, 'error'); return; }
    const session = e.session;
    if (baseline?.session !== session) baseline = null;
    if (!baseline) baseline = { session, key: sourceKey, bytes: new Uint8Array(originalBytes) };const allocated=()=>[...(e.assets??new Map())].filter(([path])=>/\.beats-[^/]+\.wav$/.test(path)).reduce((sum,[,value])=>sum+(value?.byteLength??value?.size??0),0);
    const dialog = node('dialog', null, document.body); dialog.className = 'rpp-audio-beats'; dialog.dataset.modInteractive = 'true'; dialog.setAttribute('aria-label','音频补白/裁切');
    node('h2','音频补白/裁切',dialog);
    node('p','正数在音乐首尾添加静音，负数裁掉音乐。只改音频，不同步谱面；音符、事件和 META.offset 保持原值。',dialog);
    const field = (label, value, min) => { const row = node('label', label, dialog), input = node('input',null,row); input.type = 'number'; input.step = 'any'; input.required = true; input.value = String(value); if (min !== undefined) input.min = String(min); input.setAttribute('aria-label',label); return input; };
    const head = field('开头拍数（可为负数）',0), tail = field('结尾拍数（可为负数）',0), bpm = field('参考 BPM（可编辑）',referenceAudioBpm(e),0.000001);
    const mode=node('select',null,dialog);mode.setAttribute('aria-label','音频处理方式');for(const[value,text]of[['adjust','按拍数增减'],['range','按原音频拍点截取']]){const option=node('option',text,mode);option.value=value;}mode.value='adjust';
    const start=field('保留起点拍（原音频第0拍起）',0,0),end=field('保留终点拍（空白为原结尾）','',0);end.required=false;start.parentElement.hidden=end.parentElement.hidden=true;
    node('small','原音频0秒为第0拍；固定参考BPM换算，不计META偏移和变速。范围模式同时按本次操作前的音频定位，起点包含、终点不包含。',dialog);
    const summary = node('pre',null,dialog), alert = node('p',null,dialog); alert.setAttribute('role','alert'); summary.setAttribute('role','status');
    const footer = node('footer',null,dialog), restore = node('button','恢复本会话原音频',footer), close = node('button','关闭',footer), apply = node('button','应用音频修改',footer);
    for (const button of [restore,close,apply]) button.type = 'button';
    const controller = new AbortController(); let writing=false,busy = false, source = e.audio.buffer, chart = e.chart, name = sourceName, outputName = '';
    const release = api.lockEditing?.({ roots: [], reason: '音频补白/裁切' });
    const current = () => {
      if (disposed || controller.signal.aborted || e.session !== session || e.chart !== chart || e.home || !e.hasDocument || e.audio.buffer !== source || songName() !== name) { const error = Error('音频或谱面已变化，请重新打开工具'); error.name = 'AbortError'; throw error; }
    };
    const uniqueName = () => {
      const base = assetPath(e.assets, name, e.chartName).replace(/\.[^/.]+$/, '');
      let candidate;
      do { candidate = `${base}.beats-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}.wav`; } while (e.assets?.has(candidate));
      return candidate;
    };
    const options = () => ({ sampleRate: source.sampleRate, length: source.length, numberOfChannels: source.numberOfChannels, headBeats: head.value, tailBeats: tail.value,mode:mode.value,startBeat:start.value,endBeat:end.value, bpm: bpm.value });
    const preview = () => {
      if (busy) return;
      try { current(); const plan = planAudioBeats(options());if(allocated()+plan.bytes>256*1024*1024)throw Error('本工程工具输出累计超过256 MiB，请先在资源库清理不再引用的旧输出'); outputName = uniqueName(); summary.textContent = `源音频：${name}\n${source.numberOfChannels} 声道 · ${source.sampleRate} Hz\n时长：${(source.length/source.sampleRate).toFixed(6)} → ${plan.duration.toFixed(6)} 秒\n帧数：${source.length} → ${plan.outputFrames}（开头 ${plan.headFrames >= 0 ? '+' : ''}${plan.headFrames}，结尾 ${plan.tailFrames >= 0 ? '+' : ''}${plan.tailFrames}）\n保留原音频范围：[${(plan.sourceStart/source.sampleRate).toFixed(6)}, ${(plan.sourceEnd/source.sampleRate).toFixed(6)}) 秒\n输出：${outputName}\nPCM16 WAV：${plan.bytes.toLocaleString()} 字节`; alert.textContent = ''; apply.disabled = plan.headFrames === 0 && plan.tailFrames === 0; }
      catch (error) { alert.textContent = error.message; apply.disabled = true; }
      restore.disabled = assetPath(e.assets, name, e.chartName) === baseline.key;
    };
    const setBusy = value => { busy = value; for (const input of [head,tail,bpm,mode,start,end,apply,restore]) input.disabled = value; close.textContent = value ? '取消处理并关闭' : '关闭'; };
    const refresh = () => { source = e.audio.buffer; chart = e.chart; name = songName(); head.value = tail.value = start.value = '0';end.value=''; };
    apply.onclick = async () => {
      if (busy) return;
      try {
        current(); const plan = planAudioBeats(options());if(allocated()+plan.bytes>256*1024*1024)throw Error('本工程工具输出累计超过256 MiB，请先清理旧输出');
        if (plan.headFrames === 0 && plan.tailFrames === 0) return;
        if ((plan.headFrames < 0 || plan.tailFrames < 0) && !globalThis.confirm(`会裁掉音乐：开头 ${Math.max(0,-plan.headFrames)} 帧（${(Math.max(0,-plan.headFrames)/source.sampleRate).toFixed(6)} 秒），结尾 ${Math.max(0,-plan.tailFrames)} 帧（${(Math.max(0,-plan.tailFrames)/source.sampleRate).toFixed(6)} 秒）。\n只改音频，不同步谱面；音符、事件和 META.offset 不移动。\n原音乐仍保留，可在本会话恢复。确认裁切？`)) return;
        current(); setBusy(true); e.playback?.pause?.();
        const result = await encodeAudioBeats({ ...options(), channelData: Array.from({length:source.numberOfChannels}, (_,i) => source.getChannelData(i)) }, { signal: controller.signal, check: current });
        current(); writing=true;close.disabled=true;close.textContent='正在替换音频…'; await writer()(outputName, result.bytes, 'song');
        if (disposed || controller.signal.aborted || e.session !== session) return;
        refresh(); api.notify('已修改音频，谱面时间保持不变；请自行保存工程','success');
      } catch (error) { if (!controller.signal.aborted) alert.textContent = error.message; }
      finally { writing=false;close.disabled=false;setBusy(false); if (!controller.signal.aborted) { const message = alert.textContent; preview(); if (message) alert.textContent = message; } }
    };
    restore.onclick = async () => {
      if (busy) return;
      try { current(); const target=e.assets?.get(baseline.key); if (!(target instanceof Uint8Array) || target.length!==baseline.bytes.length || !target.every((byte,i)=>byte===baseline.bytes[i])) throw Error('原音频素材已被移除或替换，已停止恢复，不会覆盖当前工程素材。'); setBusy(true);writing=true;close.disabled=true;close.textContent='正在恢复音频…'; await writer()(baseline.key, new Uint8Array(baseline.bytes), 'song'); if (disposed || controller.signal.aborted || e.session !== session) return; refresh(); api.notify('已恢复本会话原音频；请自行保存工程','success'); }
      catch (error) { if (!controller.signal.aborted) alert.textContent = error.message; }
      finally { writing=false;close.disabled=false;setBusy(false); if (!controller.signal.aborted) { const message = alert.textContent; preview(); if (message) alert.textContent = message; } }
    };
    mode.onchange=()=>{const range=mode.value==='range';head.parentElement.hidden=tail.parentElement.hidden=range;start.parentElement.hidden=end.parentElement.hidden=!range;preview();};for (const input of [head,tail,bpm,start,end]) input.oninput = preview;
    dialog.addEventListener('cancel',event=>{if(writing)event.preventDefault();});close.onclick = () => {if(!writing)dialog.close();};
    const record = { dialog, controller }; active = record;
    dialog.addEventListener('close', () => { controller.abort(); release?.(); dialog.remove(); if (active === record) active = null; }, { once:true });
    preview(); dialog.showModal(); head.focus();
  };
  return () => { disposed = true; active?.controller.abort(); active?.dialog.close(); active?.dialog.remove(); active = null; baseline = null; entry.remove(); style.remove(); };
}
