export function bpmWorkerMain(analyzeBpm) {
  self.onmessage = ({ data }) => {
    let last = -Infinity;
    try {
      const result = analyzeBpm(data.samples, data.sampleRate, data.min, data.max, {
        onProgress(stage, fraction) {
          const now = performance.now();
          if (fraction < 1 && now - last < 40) return;
          last = now;
          self.postMessage({ type: 'progress', stage, fraction });
        },
      });
      self.postMessage({ type: 'result', result });
    } catch (error) {
      self.postMessage({ type: 'error', message: String(error?.message ?? error) });
    }
  };
}
export const abortError = () => new DOMException('BPM 测量已取消', 'AbortError');
export function abortable(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(abortError()); };
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(value => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(abortError()); else resolve(value);
    }, error => {
      signal.removeEventListener('abort', abort);
      reject(signal.aborted ? abortError() : error);
    });
    if (signal.aborted) abort();
  });
}
export function runBpmWorker({ samples, sampleRate, min, max, source, signal, onProgress }, runtime = globalThis) {
  return new Promise((resolve, reject) => {
    let worker, settled = false;
    const urls = [];
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      if (worker) { worker.onmessage = worker.onerror = worker.onmessageerror = null; worker.terminate(); }
      for (const url of urls) runtime.URL.revokeObjectURL(url);
      if (error) reject(error); else resolve(result);
    };
    const abort = () => finish(abortError());
    if (signal?.aborted) { abort(); return; }
    try {
      if (typeof runtime.Worker !== 'function') throw new Error('当前环境不支持后台 BPM 测量，请更新编辑器');
      if (!source?.trim()) throw new Error('BPM 分析模块缺失');
      const coreURL = runtime.URL.createObjectURL(new runtime.Blob([source], { type: 'text/javascript' }));
      urls.push(coreURL);
      const entry = `import { analyzeBpm } from ${JSON.stringify(coreURL)};\n(${bpmWorkerMain.toString()})(analyzeBpm);`;
      const workerURL = runtime.URL.createObjectURL(new runtime.Blob([entry], { type: 'text/javascript' }));
      urls.push(workerURL);
      worker = new runtime.Worker(workerURL, { type: 'module', name: 'rpen-plus-bpm' });
      worker.onmessage = ({ data }) => {
        if (settled) return;
        if (data?.type === 'progress') {
          if (Number.isFinite(data.fraction)) onProgress?.(data.stage, Math.max(0, Math.min(1, data.fraction)));
        } else if (data?.type === 'result') finish(null, data.result);
        else if (data?.type === 'error') finish(new Error(data.message || 'BPM 分析失败'));
      };
      worker.onerror = event => { event.preventDefault?.(); finish(new Error(event.message || '无法启动后台 BPM 分析')); };
      worker.onmessageerror = () => finish(new Error('无法读取后台 BPM 分析结果'));
      signal?.addEventListener('abort', abort, { once: true });
      const copy = new Float32Array(samples);
      worker.postMessage({ samples: copy, sampleRate, min, max }, [copy.buffer]);
      if (signal?.aborted) abort();
    } catch (error) { finish(error); }
  });
}
