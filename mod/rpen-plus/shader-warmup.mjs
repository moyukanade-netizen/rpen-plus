// Opt-in preparation of the native program cache. No rendering, texture uploads,
// shader substitutions, or compilation of custom assets.
const SETTLE_MS = 450;
const LOOK_AHEAD_SECONDS = 8;
const MAX_ATTEMPTS = 3;
const MAX_IDLE_MISSES = 4;
const MAX_SCAN = 256;
const MAX_SOURCE = 32 * 1024;
const MAX_CACHE_SIZE = 48; // Leave headroom under ShaderPipeline's 64-entry FIFO.
const MIN_IDLE_MS = 8;
const STOP_MS = 16;

function unchanged(editor, doc, visit) {
  const { renderer, chart, tempo, canvas, runtime, pipeline } = visit;
  return doc.visibilityState === 'visible' && (!doc.hasFocus || doc.hasFocus()) &&
    editor.hasDocument && !editor.home && editor.audio?.playing === false && !editor.playback?.pending &&
    !editor.interactionBusy && !editor.spatialTool?.enabled && !renderer.spatialForeground && !renderer.largeChartView &&
    editor.preview === renderer && renderer.visible && renderer.applyShaders && renderer.shaderCanvas === canvas &&
    canvas.isConnected && renderer.shaderRuntime === runtime && renderer.shaderPipeline === pipeline &&
    editor.chart === chart && editor.tempo === tempo && runtime.chart === chart && runtime.tempo === tempo &&
    runtime.generation === visit.generation && !pipeline.disabled &&
    (!pipeline.gl || (pipeline.canvas === canvas && !pipeline.gl.isContextLost())) &&
    Number.isFinite(visit.seconds) && editor.chartSeconds?.() === visit.seconds;
}

function candidate(visit) {
  const { runtime, pipeline, chart, tempo, seconds, tried } = visit;
  if (!Array.isArray(runtime.effects) || !(runtime.sources instanceof Map) || !(runtime.paths instanceof Map) ||
      !(pipeline.programs instanceof Map) || pipeline.programs.size >= MAX_CACHE_SIZE) return null;
  let winner = null;
  for (let i = 0; i < Math.min(runtime.effects.length, MAX_SCAN); i++) {
    const effect = runtime.effects[i];
    // ShaderRuntime.compile already resolved these paths. Do not load anything
    // or treat a file as a builtin merely because its GLSL has the builtin tag.
    if (!runtime.paths.has(effect.sourceName) || runtime.paths.get(effect.sourceName)) continue;
    const effectSeconds = tempo.seconds(effect.startBeat, chart.judgeLineList?.[effect.line]?.bpmfactor ?? 1);
    if (!Number.isFinite(effectSeconds) || effectSeconds <= seconds || effectSeconds - seconds > LOOK_AHEAD_SECONDS ||
        !Number.isFinite(effect.endBeat) || effect.endBeat <= effect.startBeat || (winner && effectSeconds >= winner.seconds)) continue;
    const key = runtime.key(effect.shader, effect.sourceName);
    if (key !== effect.shader && key !== effect.shader + ':legacy') continue;
    const source = runtime.sources.get(key);
    if (typeof source !== 'string' || !source.startsWith('// @rpen-builtin\n') || source.length > MAX_SOURCE ||
        pipeline.programs.has(source) || tried.has(source)) continue;
    winner = { name: effect.shader, source, seconds: effectSeconds };
  }
  return winner;
}

function warm(visit, work) {
  const { pipeline, canvas } = visit;
  const oldCanvas = pipeline.canvas, oldGl = pipeline.gl, oldDisabled = pipeline.disabled, oldWebgl2 = pipeline.webgl2;
  try {
    if (!pipeline.gl && !pipeline.ensure(canvas)) throw Error('GL unavailable for shader warmup');
  } catch {
    // A failed speculative acquisition must not disable or pin the native path.
    pipeline.canvas = oldCanvas; pipeline.gl = oldGl; pipeline.disabled = oldDisabled;
    if (oldWebgl2 === undefined) delete pipeline.webgl2; else pipeline.webgl2 = oldWebgl2;
    return false;
  }
  if (pipeline.canvas !== canvas || pipeline.gl.isContextLost()) return false;
  const report = pipeline.report, error = pipeline.lastError;
  const hadReport = Object.hasOwn(pipeline, 'report'), hadError = Object.hasOwn(pipeline, 'lastError');
  let result;
  try {
    // Native compile is synchronous. Keep failed speculative compiles out of
    // both error reporting and the render cache; native rendering may retry.
    pipeline.report = undefined;
    result = pipeline.compile(work.name, work.source, false, false);
  } catch {
    return false;
  } finally {
    if (hadReport) pipeline.report = report; else delete pipeline.report;
    if (hadError) pipeline.lastError = error; else delete pipeline.lastError;
    if (!result) {
      pipeline.programErrors?.delete(work.source);
      const entry = pipeline.programs.get(work.source);
      if (entry?.program) pipeline.gl.deleteProgram(entry.program);
      pipeline.programs.delete(work.source);
    }
  }
  return Boolean(result && pipeline.programs.get(work.source) === result);
}

export function installShaderWarmup(api, env = { win: globalThis.window, doc: globalThis.document }) {
  const { win, doc } = env;
  if (!doc || !win?.requestIdleCallback || !win.cancelIdleCallback || !win.requestAnimationFrame ||
      !win.cancelAnimationFrame || !api.onPreview || !api.onFrame) return () => {};
  const editor = api.editor;
  let visit, pending, disposed = false;
  const now = () => win.performance.now();
  function cancel() {
    if (!pending) return;
    const { frame, timer, idle } = pending;
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    if (timer !== undefined) win.clearTimeout(timer);
    if (idle !== undefined) win.cancelIdleCallback(idle);
    pending = undefined;
  }
  function schedule(check) {
    if (disposed || pending || check.done || !unchanged(editor, doc, check) || !candidate(check)) return;
    const job = pending = {};
    const valid = () => pending === job && visit === check && !disposed && unchanged(editor, doc, check);
    job.timer = win.setTimeout(() => {
      job.timer = undefined;
      if (!valid()) { if (pending === job) cancel(); return; }
      // This is reached only after an actual onPreview callback; hand at least
      // one browser animation-frame opportunity back before requesting idle.
      job.frame = win.requestAnimationFrame(() => {
        job.frame = undefined;
        if (!valid()) { if (pending === job) cancel(); return; }
        job.idle = win.requestIdleCallback(deadline => {
          job.idle = undefined;
          if (!valid()) { if (pending === job) cancel(); return; }
          pending = undefined;
          if (deadline.didTimeout || deadline.timeRemaining() < MIN_IDLE_MS) {
            if (++check.idleMisses >= MAX_IDLE_MISSES) check.done = true;
            else schedule(check);
            return;
          }
          check.idleMisses = 0;
          const work = candidate(check);
          if (!work) return;
          check.tried.add(work.source);
          const before = now();
          const ok = warm(check, work);
          // Synchronous GL work cannot be preempted. Stop this visit's queue
          // after a failure or a long task rather than moving several hitches.
          if (!ok || now() - before > STOP_MS || check.tried.size >= MAX_ATTEMPTS) check.done = true;
          else schedule(check);
        });
      });
    }, SETTLE_MS);
  }
  const offPreview = api.onPreview(frame => {
    if (disposed) return;
    const renderer = frame.renderer;
    if (!renderer || renderer !== editor.preview) return;
    const runtime = renderer.shaderRuntime, pipeline = renderer.shaderPipeline, canvas = renderer.shaderCanvas;
    if (!runtime || !pipeline || typeof pipeline.ensure !== 'function' || typeof pipeline.compile !== 'function' || !canvas) return;
    const { chart, tempo, seconds } = frame;
    if (!visit || visit.renderer !== renderer || visit.chart !== chart || visit.tempo !== tempo || visit.runtime !== runtime ||
        visit.pipeline !== pipeline || visit.canvas !== canvas || visit.generation !== runtime.generation) {
      cancel(); visit = { renderer, runtime, pipeline, canvas, chart, tempo, seconds, generation: runtime.generation, tried: new Set(), idleMisses: 0, done: false };
    } else if (visit.seconds !== seconds) {
      cancel(); visit.seconds = seconds;
    }
    schedule(visit);
  }, { target: 'preview' });
  const offFrame = api.onFrame(() => {
    if (pending && !unchanged(editor, doc, visit)) cancel();
  });
  const events = ['pointerdown', 'keydown', 'wheel', 'visibilitychange'];
  function activity() { cancel(); }
  for (const name of events) doc.addEventListener(name, activity, true);
  win.addEventListener('blur', activity);
  return () => {
    disposed = true; cancel(); visit = undefined;
    offFrame?.(); offPreview?.();
    win.removeEventListener('blur', activity);
    for (const name of events) doc.removeEventListener(name, activity, true);
  };
}
