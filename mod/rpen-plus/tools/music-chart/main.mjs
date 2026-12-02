import { assetPath, resourceReferences } from '@rpen/platform/files.mjs';
import { estimateBeatOffset } from './bpm.mjs';
import { startBeatPreview } from './beat-preview.mjs';
import { abortable, abortError, runBpmWorker } from './bpm-worker.mjs';
import { formatBpmResult } from './bpm-result.mjs';
export function activate(api) {
  const prefix=(api.id??'music-chart').replace(/[^a-z0-9-]/gi,'-');
  const CONFIRM_ID=prefix+'-tempo-confirm', STYLE_ID=prefix+'-tempo-style';
  let disposed = false;
  let busy = false;
  let settle = null;
  let command;
  const contexts = new Set();
  let request = null;
  const alive = () => !disposed && !api.signal.aborted;
  const assertAlive = () => { if (!alive()) throw new DOMException('Tool disabled', 'AbortError'); };
  const read = name => api.settings.get(name);
  const range = () => ({
    min: Math.max(40, Math.min(120, Number(read('bpm-min')) || 60)),
    max: Math.min(600, Math.max(120, Number(read('bpm-max')) || 400)),
  });
  const closeContext = context => { try { context.close().catch(() => {}); } catch {} };
  const analyze = async (bytes, job) => {
    assertAlive();
    if (typeof Worker !== 'function') throw new Error('当前环境不支持后台 BPM 测量，请更新编辑器');
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error('当前环境不支持音频分析');
    const context = new Context();
    contexts.add(context);
    const abortDecode = () => closeContext(context);
    job.signal.addEventListener('abort', abortDecode, { once: true });
    let audio;
    try {
      const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      audio = await abortable(context.decodeAudioData(data), job.signal);
    } finally {
      job.signal.removeEventListener('abort', abortDecode);
      contexts.delete(context);
      closeContext(context);
    }
    assertAlive();
    if (job.signal.aborted) throw abortError();
    updateProgress('准备后台分析…');
    const { min, max } = range();
    const seconds = Math.min(audio.duration, Math.max(20, Math.min(120, Number(read('max-seconds')) || 90)));
    const length=Math.floor(audio.sampleRate*seconds);let channel=0,strongest=-1;for(let index=0;index<audio.numberOfChannels;index++){const data=audio.getChannelData(index);let energy=0;const step=Math.max(1,Math.floor(length/65536));for(let at=0;at<length;at+=step)energy+=data[at]*data[at];if(energy>strongest){strongest=energy;channel=index;}}
    const samples = audio.getChannelData(channel).subarray(0,length);
    const result = await runBpmWorker({ samples, sampleRate: audio.sampleRate, min, max,
      source: api.package.text('tools/music-chart/bpm.mjs'), signal: job.signal,
      onProgress: (stage, fraction) => {
        if (request === job && !job.signal.aborted && alive()) updateProgress(stage, fraction);
      },
    });
    if (!result) throw new Error('测速失败：音频太短或节拍不明显');
    return {...formatBpmResult(result, read('round-bpm') !== false), phaseData:result.phaseData, audio};
  };
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${CONFIRM_ID}{border:0;padding:0;background:transparent;color:#eee}
#${CONFIRM_ID}::backdrop{background:#0008}
#${CONFIRM_ID} .mc-box{width:min(420px,92vw);max-height:82vh;overflow:auto;background:#262626;border:1px solid #555;color:#eee;font-size:12px}
#${CONFIRM_ID} .mc-head{padding:8px 10px;border-bottom:1px solid #444;font-size:13px}
#${CONFIRM_ID} .mc-body{padding:10px;display:flex;flex-direction:column;gap:8px}
#${CONFIRM_ID} .mc-row{display:flex;align-items:center;gap:6px}
#${CONFIRM_ID} input[type=number]{width:96px}
#${CONFIRM_ID} .mc-candidates{display:flex;gap:6px;flex-wrap:wrap}
#${CONFIRM_ID} .mc-note,#${CONFIRM_ID} .mc-phase{color:#c4c4c4}
#${CONFIRM_ID} .mc-grid{display:grid;gap:8px}#${CONFIRM_ID} .mc-row{flex-wrap:wrap}
#${CONFIRM_ID} .mc-foot{display:flex;justify-content:flex-end;gap:6px;padding:0 10px 10px}
#${CONFIRM_ID} [hidden]{display:none!important}
#${CONFIRM_ID} progress{width:100%}
#${CONFIRM_ID} .mc-spinner{display:inline-block;width:12px;height:12px;border:2px solid #666;border-top-color:#ddd;border-radius:50%;animation:mc-spin 1s linear infinite}
@keyframes mc-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){#${CONFIRM_ID} .mc-spinner{animation:none}}
`;
  api.mount(style, document.head);
  const dialog = document.createElement('dialog');
  dialog.id = CONFIRM_ID;
  dialog.innerHTML = `<div class="mc-box">
    <div class="mc-head"><strong>测速助手 · BPM 与偏移</strong></div>
    <div class="mc-body">
      <div class="mc-progress" hidden><div class="mc-row"><span class="mc-spinner" aria-hidden="true"></span><span class="mc-stage" role="status" aria-live="polite"></span></div><progress max="1" aria-label="BPM 测量进度"></progress></div>
      <div class="mc-row mc-result"><span>测得</span><input aria-label="候选 BPM" class="mc-value" type="number" min="20" max="600" step="0.5"><span>BPM</span></div>
      <div class="mc-candidates"></div>
      <div class="mc-grid" hidden>
       <label>第 0 拍偏移 <input aria-label="第 0 拍偏移（毫秒）" class="mc-offset" type="number" step="1"> ms</label>
       <div class="mc-row"><button type="button" data-beat="-1">前移一拍</button><button type="button" data-ms="-1">−1 ms</button><button type="button" data-ms="1">+1 ms</button><button type="button" data-beat="1">后移一拍</button></div>
       <button type="button" class="mc-estimate">按当前 BPM 重估偏移</button><p class="mc-phase" role="status"></p>
       <div class="mc-row"><label>从 <input aria-label="试听起点（秒）" class="mc-start" type="number" step="0.1" min="0"> 秒试听</label><button class="mc-play" type="button">原曲＋打击音</button></div>
       <div class="mc-row"><label><input class="mc-write-bpm" type="checkbox">写入 BPM</label><label><input class="mc-write-offset" type="checkbox">写入 offset</label></div>
     </div><div class="mc-note" role="status"></div>
    </div>
    <div class="mc-foot"><button class="mc-cancel" type="button">取消</button><button class="mc-apply" type="button">应用</button></div>
  </div>`;
  api.mount(dialog, document.body);
  const input = dialog.querySelector('.mc-value');
  const note = dialog.querySelector('.mc-note');
  const progressBox = dialog.querySelector('.mc-progress');
  const progress = dialog.querySelector('progress');
  const stageText = dialog.querySelector('.mc-stage');
  const applyButton = dialog.querySelector('.mc-apply');
  const setMeasuring = measuring => {
    dialog.querySelector('.mc-grid').hidden = measuring;
    progressBox.hidden = !measuring;
    dialog.querySelector('.mc-result').hidden = measuring;
    dialog.querySelector('.mc-candidates').hidden = measuring;
    note.hidden = measuring;
    applyButton.hidden = measuring;
    applyButton.disabled = measuring;
  };
  let lastProgress = -Infinity;
  const updateProgress = (stage, fraction) => {
    const now = performance.now();
    if (Number.isFinite(fraction) && fraction < 1 && now - lastProgress < 40) return;
    lastProgress = now;
    const labels = { spectral: '分析音频频谱', flux: '提取节拍特征', onset: '提取节拍特征', onsets: '提取节拍特征', autocorrelation: '搜索 BPM 候选', candidates: '搜索 BPM 候选', scoring: '评估 BPM 候选' };
    stageText.textContent = Number.isFinite(fraction)
      ? `${labels[stage] ?? '正在分析节拍'}… ${Math.round(fraction * 100)}%`
      : stage;
    if (Number.isFinite(fraction)) progress.value = fraction;
    else progress.removeAttribute('value');
  };
  const offset=dialog.querySelector('.mc-offset'), start=dialog.querySelector('.mc-start'), play=dialog.querySelector('.mc-play');
  const writeBpm=dialog.querySelector('.mc-write-bpm'),writeOffset=dialog.querySelector('.mc-write-offset'),phase=dialog.querySelector('.mc-phase');
  let audition=null, currentResult=null, checkSource=null, estimatedAt=null;
  function stopAudition(){const job=audition;audition=null;job?.abort();play.textContent='原曲＋打击音';}
  function estimate(){stopAudition();if(!currentResult)return;const guess=estimateBeatOffset(currentResult.phaseData,Number(input.value));
    if(!guess){invalidateEstimate();phase.textContent='拍点证据不足：请手动校准偏移。';writeOffset.checked=false;return;}
    estimatedAt=Number(input.value);writeOffset.disabled=false;offset.value=String(Math.round(guess.offsetMs));phase.textContent='估计的是拍点网格，不是唯一首拍。请试听；整拍移动不会改变节拍声的位置。';}
  function invalidateEstimate(){estimatedAt=null;writeOffset.checked=false;writeOffset.disabled=true;}
  function manualOffset(){stopAudition();estimatedAt=null;writeOffset.disabled=false;phase.textContent='手动偏移：改变 BPM 不会覆盖此值。';}
  input.oninput=()=>{stopAudition();if(estimatedAt!==null&&estimatedAt!==Number(input.value)){invalidateEstimate();phase.textContent='自动偏移已过期：请重新估算或手动调整。';}};
  offset.oninput=manualOffset;start.oninput=stopAudition;
  dialog.querySelector('.mc-estimate').onclick=estimate;
  for(const b of dialog.querySelectorAll('[data-ms],[data-beat]'))b.onclick=()=>{const tempo=Number(input.value);if(!Number.isFinite(tempo)||tempo<=0)return;manualOffset();offset.value=String(Math.round((Number(offset.value)||0)+(b.dataset.ms?Number(b.dataset.ms):Number(b.dataset.beat)*60000/tempo)));};
  play.onclick=async()=>{if(audition){stopAudition();return;}if(!currentResult)return;
    const job=new AbortController();audition=job;
    try{checkSource();const bpm=Number(input.value),ms=Number(offset.value),from=Number(start.value),{min,max}=range();
      if(!input.value||bpm<min||bpm>max||!Number.isFinite(bpm)||!offset.value||!Number.isSafeInteger(ms)||!start.value||!Number.isFinite(from)||from<0||from>=currentResult.audio.duration)throw Error('请检查 BPM、偏移和试听起点。');
      api.editor.pause?.();play.textContent='停止试听';await startBeatPreview({buffer:currentResult.audio,bpm,offsetMs:ms,startSeconds:from,duration:8,musicVolume:api.editor.audio?.volume??0,hitVolume:api.editor.hitSounds?.enabled===false?0:(api.editor.hitSounds?.volume??0),signal:job.signal,onEnded:()=>{if(audition===job)stopAudition();}});
    }catch(error){if(audition===job){stopAudition();note.textContent=String(error.message??error);}}};
  const cancel = () => { request?.abort(); finish(null); };
  const finish = value => {
    stopAudition();currentResult=null;checkSource=null;
    const resolve = settle;
    settle = null;
    if (dialog.open) dialog.close();
    resolve?.(value);
  };
  const askBpm = (result,chart,guard) => new Promise(resolve => {
    if (!alive()) { resolve(null); return; }
    setMeasuring(false);
    settle = resolve;currentResult=result;checkSource=guard;estimatedAt=null;
    const multi=(chart.BPMList?.length??0)>1;writeBpm.disabled=multi;writeBpm.checked=!multi;writeOffset.checked=false;
    offset.value=String(Math.round(Number(chart.META?.offset)||0));start.value=String(Math.max(0,Math.min(Math.round((Number(api.editor.audio?.time)||0)*10)/10,Math.max(0,Math.floor(result.audio.duration)-1))));
    input.value = String(result.bpm);
    estimate();note.textContent = multi?'多段 BPM：仅允许写入 offset；试听为固定 BPM，不模拟变速。':'正偏移表示第 0 拍晚于音频起点。试听不会写谱，勾选所需项目后应用。';
    const candidates = dialog.querySelector('.mc-candidates');
    candidates.replaceChildren();
    for (const value of result.candidates) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = String(value);
      chip.onclick = () => { const manual=estimatedAt===null&&!writeOffset.disabled; input.value=String(value); if(manual){stopAudition();phase.textContent='保留手动偏移；需要时可按当前 BPM 重估。';}else estimate(); };
      candidates.append(chip);
    }
    try {
      if (!dialog.open) dialog.showModal();
      input.focus();
      input.select();
    } catch (error) {
      finish(null);
      if (alive()) api.notify(String(error?.message ?? error), 'error');
    }
  });
  dialog.querySelector('.mc-apply').onclick = () => {
    if (!alive() || request?.signal.aborted) { finish(null); return; }
    if (applyButton.disabled) return;
    const value = Number(input.value);
    const { min, max } = range();
    const wantsBpm=writeBpm.checked&&!writeBpm.disabled;
    if (wantsBpm && (!Number.isFinite(value) || value < min || value > max)) {
      note.textContent = `请输入 ${min}–${max} 之间的 BPM`;
      return;
    }
    if(!wantsBpm&&!writeOffset.checked){note.textContent='请选择要写入的项目。';return;}
    if(writeOffset.checked&&(writeOffset.disabled||(estimatedAt!==null&&estimatedAt!==value))){note.textContent='请重估或手动调整偏移。';return;}
    const ms=Number(offset.value);if(writeOffset.checked&&(!offset.value||!Number.isSafeInteger(ms))){note.textContent='请输入整数毫秒偏移。';return;}
    finish({bpm:value,offsetMs:ms,writeBpm:writeBpm.checked&&!writeBpm.disabled,writeOffset:writeOffset.checked});
  };
  dialog.querySelector('.mc-cancel').onclick = cancel;
  api.listen(dialog, 'cancel', event => { event.preventDefault(); cancel(); });
  api.listen(dialog, 'close', () => { if (!dialog.open && (settle || request)) cancel(); });
  const measureCurrent = async () => {
    if (!alive() || busy) return;
    if (!api.editor.hasDocument) { api.notify('请先打开一份谱面', 'warning'); return; }
    const chart = api.editor.chart;
    const session = api.editor.session;
    const assetKey=()=>assetPath(api.editor.assets??new Map(),resourceReferences(chart,api.editor.assets??new Map(),api.editor.chartName??'').song,api.editor.chartName??'');
    const asset=assetKey();const bytes=asset?api.editor.assets?.get(asset):null;
    if (!bytes) { api.notify('当前谱面没有可读的音频素材', 'warning'); return; }
    const assertCurrent = () => {
      assertAlive();
      if (!api.editor.hasDocument || api.editor.chart !== chart || api.editor.session !== session || assetKey() !== asset || api.editor.assets?.get(asset) !== bytes) {
        throw new Error('谱面或音频已改变，请重新测量 BPM');
      }
    };
    busy = true;
    measureButton.disabled = true;
    const job = new AbortController();
    request = job;
    try {
      setMeasuring(true);
      lastProgress = -Infinity;
      updateProgress('正在解码音频…');
      dialog.showModal();
      dialog.querySelector('.mc-cancel').focus();
      const result = await analyze(bytes, job);
      if (job.signal.aborted || request !== job) throw abortError();
      assertCurrent();
      const choice = await askBpm(result,chart,assertCurrent);
      if (choice === null) return;
      if (job.signal.aborted || request !== job) throw abortError();
      assertCurrent();
      const next={...chart};
      if(choice.writeBpm){if((chart.BPMList?.length??0)>1)throw Error('不能覆盖多段变速');const first=chart.BPMList?.[0];next.BPMList=[{...first,startTime:first?.startTime??[0,0,1],bpm:choice.bpm}];}
      if(choice.writeOffset)next.META={...chart.META,offset:choice.offsetMs};
      const unchanged=(!choice.writeBpm||(chart.BPMList?.length===1&&chart.BPMList[0].bpm===choice.bpm))&&(!choice.writeOffset||chart.META?.offset===choice.offsetMs);
      if(unchanged){api.notify('所选字段未改变，无需写入。','info');return;}
      const accepted=await api.editor.commit('测速助手：应用测量结果',next);
      const actual=api.editor.chart;
      if(accepted===false||api.editor.session!==session||!api.editor.hasDocument||!actual||
        (choice.writeBpm&&(actual.BPMList?.length!==1||actual.BPMList[0].bpm!==choice.bpm))||
        (choice.writeOffset&&actual.META?.offset!==choice.offsetMs))throw Error('宿主未接受修改或最终字段不符，请核对当前谱面。');
      api.notify('已应用所选测量结果，可用宿主撤销。','success');
    } catch (error) {
      if (alive() && error?.name !== 'AbortError') api.notify(String(error?.message ?? error), 'error');
    } finally {
      if (request === job) {
        request = null;
        job.abort();
        finish(null);
        setMeasuring(false);
        busy = false;
        if (alive()) measureButton.disabled = false;
      }
    }
  };
  const measureButton = document.createElement('button');
  measureButton.type = 'button';
  measureButton.textContent = '测 BPM / offset';
  measureButton.title = '测量当前音频的 BPM 和拍点偏移';
  measureButton.onclick = measureCurrent;
  const grid = document.querySelector('[data-panel="chart"] .action-grid') ?? document.querySelector('.editor-toolbar');
  if (grid) api.mount(measureButton, grid);
  else {
    measureButton.style.cssText = 'position:fixed;right:16px;bottom:96px;z-index:900';
    api.mount(measureButton, document.body);
  }
  command = api.commands?.register?.call(api.commands, {
    id: 'measure-current-bpm',
    title: '测量 BPM 和拍点偏移',
    setting: 'measure-key',
    run: measureCurrent,
  });
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    request?.abort();
    finish(null);
    for (const context of contexts) closeContext(context);
    contexts.clear();
    api.signal.removeEventListener('abort', cleanup);
    command?.();
    measureButton.remove();
    dialog.remove();
    style.remove();
  };
  api.signal.addEventListener('abort', cleanup, { once: true });
  api.dispose(cleanup);
  if (api.signal.aborted) cleanup();
  else api.log('music-chart BPM measurement ready');
  return cleanup;
}
