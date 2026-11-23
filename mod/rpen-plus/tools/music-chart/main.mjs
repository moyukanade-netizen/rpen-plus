import { abortable, abortError, runBpmWorker } from './bpm-worker.mjs';
import { formatBpmResult } from './bpm-result.mjs';
const CONFIRM_ID = 'music-chart-confirm';
const STYLE_ID = 'music-chart-style';
export function activate(api) {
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
    return formatBpmResult(result, read('round-bpm') !== false);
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
#${CONFIRM_ID} .mc-note{color:#999}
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
    <div class="mc-head"><strong>当前谱面 BPM</strong></div>
    <div class="mc-body">
      <div class="mc-progress" hidden><div class="mc-row"><span class="mc-spinner" aria-hidden="true"></span><span class="mc-stage" role="status" aria-live="polite"></span></div><progress max="1" aria-label="BPM 测量进度"></progress></div>
      <div class="mc-row mc-result"><span>测得</span><input class="mc-value" type="number" min="20" max="600" step="0.5"><span>BPM</span></div>
      <div class="mc-candidates"></div>
      <div class="mc-note"></div>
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
  const cancel = () => { request?.abort(); finish(null); };
  const finish = value => {
    const resolve = settle;
    settle = null;
    if (dialog.open) dialog.close();
    resolve?.(value);
  };
  const askBpm = result => new Promise(resolve => {
    if (!alive()) { resolve(null); return; }
    setMeasuring(false);
    settle = resolve;
    input.value = String(result.bpm);
    note.textContent = "可点选下方不同倍频的候选值，或直接输入 BPM；按 Esc 取消。";
    const candidates = dialog.querySelector('.mc-candidates');
    candidates.replaceChildren();
    for (const value of result.candidates) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = String(value);
      chip.onclick = () => { input.value = String(value); };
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
    if (!Number.isFinite(value) || value < min || value > max) {
      note.textContent = `请输入 ${min}–${max} 之间的 BPM`;
      return;
    }
    finish(value);
  };
  dialog.querySelector('.mc-cancel').onclick = cancel;
  api.listen(dialog, 'cancel', event => { event.preventDefault(); cancel(); });
  api.listen(dialog, 'close', () => { if (!dialog.open && (settle || request)) cancel(); });
  const measureCurrent = async () => {
    if (!alive() || busy) return;
    if (!api.editor.hasDocument) { api.notify('请先打开一份谱面', 'warning'); return; }
    const chart = api.editor.chart;
    const session = api.editor.session;
    const asset = chart?.META?.song;
    const bytes = asset ? api.editor.assets?.get(asset) : null;
    if (!bytes) { api.notify('当前谱面没有可读的音频素材', 'warning'); return; }
    if ((chart.BPMList?.length ?? 0) > 1) {
      api.notify("当前谱面包含多段 BPM 变化，为避免覆盖原有变速，请手动修改首段 BPM", 'warning');
      return;
    }
    const assertCurrent = () => {
      assertAlive();
      if (!api.editor.hasDocument || api.editor.chart !== chart || api.editor.session !== session || chart.META?.song !== asset || api.editor.assets?.get(asset) !== bytes) {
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
      const bpm = await askBpm(result);
      if (bpm === null) return;
      if (job.signal.aborted || request !== job) throw abortError();
      assertCurrent();
      if ((chart.BPMList?.length ?? 0) > 1) throw new Error("当前谱面包含多段 BPM 变化，请手动修改");
      api.editor.commit('设置 BPM', { ...chart, BPMList: [{ bpm, startTime: chart.BPMList?.[0]?.startTime ?? [0, 0, 1] }] });
      api.notify(`已把 BPM 设为 ${bpm}`, 'success');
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
  measureButton.textContent = '测 BPM';
  measureButton.title = '测量当前谱面 BPM（Ctrl+Shift+B）';
  measureButton.onclick = measureCurrent;
  const grid = document.querySelector('[data-panel="chart"] .action-grid') ?? document.querySelector('.editor-toolbar');
  if (grid) api.mount(measureButton, grid);
  else {
    measureButton.style.cssText = 'position:fixed;right:16px;bottom:96px;z-index:900';
    api.mount(measureButton, document.body);
  }
  command = api.commands?.register?.call(api.commands, {
    id: 'measure-current-bpm',
    title: '测量当前谱面 BPM',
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
