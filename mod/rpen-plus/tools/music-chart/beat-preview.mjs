// Audition only: the buffer is borrowed, never edited or decoded again.
export async function startBeatPreview({ buffer, bpm, offsetMs, startSeconds = 0, duration = 8, musicVolume = 1, hitVolume = 1, signal, onEnded }) {
  const abortError = () => new DOMException('试听已取消', 'AbortError');
  if (signal?.aborted) throw abortError();
  if (!Number.isFinite(buffer?.duration) || !Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds >= buffer.duration || !Number.isFinite(duration) || duration <= 0) throw new RangeError('试听片段无效');
  if (!Number.isFinite(bpm) || bpm <= 0 || bpm > 600 || !Number.isFinite(offsetMs)) throw new RangeError('试听节拍参数无效');
  const length = Math.min(duration, 8, buffer.duration - startSeconds);
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) throw new Error('当前环境不支持 Web Audio');
  const ctx = new Audio();
  const nodes = [], sources = [], page = globalThis.window;
  let song, started = false, disposed = false, cancelResume;
  const stop = () => {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener('abort', stop);
    page?.removeEventListener('pagehide', stop);
    page?.removeEventListener('unload', stop);
    cancelResume?.();
    if (song) song.onended = null;
    for (const s of sources) { try { s.stop(); } catch { /* not started */ } }
    for (const n of nodes) n.disconnect();
    void ctx.close().catch(() => {});
    if (started) onEnded?.();
  };
  const source = () => { const s = ctx.createBufferSource(); nodes.push(s); sources.push(s); return s; };
  try {
    signal?.addEventListener('abort', stop, { once: true });
    page?.addEventListener('pagehide', stop);
    page?.addEventListener('unload', stop);
    if (ctx.state !== 'running') {
      const cancelled = new Promise((_, reject) => { cancelResume = () => reject(abortError()); });
      await Promise.race([ctx.resume(), cancelled]);
      cancelResume = null;
    }
    if (disposed || signal?.aborted) throw abortError();
    const level=v=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):0;
    const bus=ctx.createGain(), gain=ctx.createGain(), hit=ctx.createGain();nodes.push(bus,gain,hit);
    bus.gain.value=1;gain.gain.value=.70*level(musicVolume);hit.gain.value=level(hitVolume);
    bus.connect(ctx.destination);gain.connect(bus);hit.connect(bus);
    song = source(); song.buffer = buffer; song.connect(gain);
    song.onended = stop;

    const click = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.035), ctx.sampleRate);
    const pcm = click.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) {
      const t = i / ctx.sampleRate;
      pcm[i] = 0.22 * Math.sin(2 * Math.PI * 1250 * t) * Math.min(1, t / 0.001) * Math.exp(-200 * t);
    }
    const when = ctx.currentTime + 0.05;
    song.start(when, startSeconds, length); // AudioBufferSourceNode defaults to 1x.
    const period = 60 / bpm, phase = (offsetMs / 1000) % period;
    // Snap arithmetic noise at exact grid boundaries, but never include the end.
    const eps = 8 * Number.EPSILON * Math.max(1, startSeconds, length);
    const first = Math.ceil((startSeconds - phase - eps) / period);
    for (let n = first; ; n++) {
      const delta = Math.max(0, (n === 0 ? 0 : n * period) + phase - startSeconds);
      if (delta >= length - eps) break;
      const tick = source(); tick.buffer = click; tick.connect(hit);
      tick.start(when + delta, 0, Math.min(click.duration, length - delta));
    }
    started = true;
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
