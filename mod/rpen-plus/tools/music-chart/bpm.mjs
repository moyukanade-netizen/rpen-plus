const MAX_SECONDS = 120;
const MAX_RATE = 8000;
const FFT_SIZE = 512;
function fftPlan(n) {
  const reverse = new Uint16Array(n), cosine = new Float64Array(n / 2), sine = new Float64Array(n / 2);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit; reverse[i] = j;
  }
  for (let i = 0; i < n / 2; i++) {
    cosine[i] = Math.cos(-2 * Math.PI * i / n);
    sine[i] = Math.sin(-2 * Math.PI * i / n);
  }
  return (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = reverse[i];
      if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; }
      im[i] = 0;
    }
    for (let length = 2; length <= n; length *= 2) {
      const half = length / 2, stride = n / length;
      for (let start = 0; start < n; start += length) {
        for (let k = 0; k < half; k++) {
          const a = start + k, b = a + half, t = k * stride;
          const vr = re[b] * cosine[t] - im[b] * sine[t];
          const vi = re[b] * sine[t] + im[b] * cosine[t];
          re[b] = re[a] - vr; im[b] = im[a] - vi;
          re[a] += vr; im[a] += vi;
        }
      }
    }
  };
}
function extractOnsets(channel, sampleRate, notify) {
  const rate = Math.min(MAX_RATE, sampleRate), step = sampleRate / rate;
  const length = Math.min(Math.floor(channel.length / step), Math.floor(MAX_SECONDS * rate));
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * step), end = Math.min(channel.length, Math.max(start + 1, Math.floor((i + 1) * step)));
    let value = 0;
    for (let j = start; j < end; j++) {
      if (!Number.isFinite(channel[j])) return null;
      value += channel[j];
    }
    samples[i] = value / (end - start);
    if ((i & 65535) === 0) notify('onsets', 0.15 * i / length);
  }
  const hop = Math.max(1, Math.round(rate / 125)), size = FFT_SIZE;
  const frames = Math.max(0, Math.floor((length - size) / hop) + 1);
  if (frames < 32) return null;
  const flux = new Float32Array(frames), previous = new Float64Array(size / 2);
  const re = new Float64Array(size), im = new Float64Array(size), window = new Float64Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1));
  const fft = fftPlan(size);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < size; i++) re[i] = samples[f * hop + i] * window[i];
    fft(re, im);
    let sum = 0;
    for (let b = 1; b < size / 2; b++) {
      const magnitude = Math.log1p(Math.hypot(re[b], im[b]));
      sum += Math.max(0, magnitude - previous[b]); previous[b] = magnitude;
    }
    flux[f] = sum;
    if ((f & 127) === 0) notify('onsets', 0.15 + 0.85 * f / frames);
  }
  const onset = new Float32Array(frames);
  let total = 0;
  for (let i = 0; i < frames; i++) {
    let mean = 0, count = 0;
    for (let j = Math.max(0, i - 8); j <= Math.min(frames - 1, i + 8); j++) { mean += flux[j]; count++; }
    onset[i] = Math.max(0, flux[i] - mean / count); total += onset[i];
  }
  if (!(total > 1e-9)) return null;
  const events = [];
  const threshold = total / frames * 0.35;
  for (let i = 1; i < frames - 1; i++) {
    if (onset[i] <= threshold || onset[i] < onset[i - 1] || onset[i] <= onset[i + 1]) continue;
    const denominator = onset[i - 1] - 2 * onset[i] + onset[i + 1];
    const delta = denominator ? Math.max(-0.5, Math.min(0.5, 0.5 * (onset[i - 1] - onset[i + 1]) / denominator)) : 0;
    events.push({ time: (i + delta) * hop / rate, weight: onset[i] });
  }
  if (events.length < 4) return null;
  const weights = events.map(e => e.weight).sort((a, b) => a - b);
  const reference = weights[Math.floor((weights.length - 1) * 0.9)];
  for (const event of events) event.weight = Math.min(1.5, event.weight / reference) ** 2;
  // Flux peaks refer to window starts, not audio attack times. For the offset
  // only, locate the steepest local rise in 2 ms blocks within each FFT window.
  const block = Math.max(1, Math.round(rate * 0.002));
  function attack(start) {
    let prev = 0, best = -Infinity, at = start, peak = 0;
    for (let j = start; j + block <= Math.min(length, start + size); j += block) {
      let energy = 0;
      for (let k = j; k < j + block; k++) energy += samples[k] ** 2;
      energy = Math.sqrt(energy / block);
      // The first block has no baseline unless the window starts at audio zero.
      if ((j > start || !start) && energy - prev > best) { best = energy - prev; at = j; }
      peak = Math.max(peak, energy); prev = energy;
    }
    return { time: at / rate, rise: best, peak };
  }
  // Interleaved seconds/weight pairs; at most one peak per two frames in
  // the existing 120 s analysis window. No audio or dense FFT data retained.
  const pairs = [];
  const initial = attack(0);
  let maxRise = 0;
  for (const e of events) {
    const local = attack(Math.round(e.time * rate));
    pairs.push(local.time, e.weight);
    maxRise = Math.max(maxRise, local.rise);
  }
  // The spectral peak finder excludes frame zero. Restore a comparable attack,
  // but do not promote very quiet pre-roll noise to the first beat.
  if (initial.peak > 0 && initial.rise > Math.max(initial.peak * 0.25, maxRise * 0.15) &&
      initial.time + size / rate < events[0].time) pairs.unshift(initial.time, 1);
  return { onset, rate: rate / hop, events, seconds: length / rate, phaseData: Float32Array.from(pairs) };
}
function correlation(onset, lag) {
  let sum = 0, left = 0, right = 0;
  for (let i = lag; i < onset.length; i++) {
    const a = onset[i], b = onset[i - lag];
    sum += a * b; left += a * a; right += b * b;
  }
  return left > 0 && right > 0 ? sum / Math.sqrt(left * right) : 0;
}
function pulseScore(events, bpm) {
  const period = 60 / bpm, tolerance = Math.min(0.035, period * 0.12);
  const bins = Math.max(16, Math.min(512, Math.ceil(period / 0.008)));
  const folded = new Float64Array(bins);
  let total = 0;
  for (const event of events) {
    const position = (event.time % period) / period * bins;
    const center = Math.round(position), radius = Math.ceil(tolerance / period * bins);
    for (let offset = -radius; offset <= radius; offset++) {
      const distance = Math.abs(center + offset - position) * period / bins;
      if (distance < tolerance) folded[((center + offset) % bins + bins) % bins] += event.weight * (1 - distance / tolerance);
    }
    total += event.weight;
  }
  let best = 0;
  for (let i = 1; i < bins; i++) if (folded[i] > folded[best]) best = i;
  const phase = best * period / bins;
  let matched = 0;
  const first = events[0].time, last = events[events.length - 1].time;
  for (const event of events) {
    const distance = Math.abs((event.time - phase) / period - Math.round((event.time - phase) / period)) * period;
    const fit = Math.max(0, Math.min(1, (tolerance - distance) / (tolerance * 0.65)));
    matched += event.weight * fit;
  }
  const expected = Math.max(1, Math.round((last - first) / period) + 1);
  const coverage = Math.min(1, matched / expected);
  return total > 0 ? matched / total * coverage : 0;
}
/** Estimate chart beat 0 in audio milliseconds, not a downbeat/meter label.
 * Whole beats are indistinguishable by phase: choose the grid point nearest
 * the earliest substantial matching onset, rather than folding away lead-in.
 * Confidence measures phase support, not certainty about the musical downbeat.
 */
export function estimateBeatOffset(phaseData, bpm) {
  if (!(phaseData instanceof Float32Array) || phaseData.length < 8 || phaseData.length % 2 ||
      !Number.isFinite(bpm) || bpm < 10 || bpm > 600) return null;
  const period = 60 / bpm, tol = Math.min(0.035, period * 0.10);
  const n = Math.ceil(period / (tol / 4)), bins = new Float64Array(n);
  const radius = Math.ceil(tol / period * n);
  let total = 0, strongest = 0, first = Infinity, last = 0;
  for (let i = 0; i < phaseData.length; i += 2) {
    const t = phaseData[i], w = phaseData[i + 1];
    if (!Number.isFinite(t) || t < 0 || !Number.isFinite(w) || w < 0) return null;
    strongest = Math.max(strongest, w); total += w;
    const pos = t % period / period * n, center = Math.round(pos);
    for (let j = center - radius; j <= center + radius; j++)
      bins[(j + n) % n] += w * Math.max(0, 1 - Math.abs(j - pos) * period / n / tol);
  }
  if (!total) return null;
  let best = 0;
  for (let j = 1; j < n; j++) if (bins[j] > bins[best]) best = j;
  const phase = best * period / n, beats = new Set();
  let earliest = Infinity, sum = 0, matched = 0;
  for (let i = 0; i < phaseData.length; i += 2) {
    const t = phaseData[i], w = phaseData[i + 1], beat = Math.round((t - phase) / period);
    const residual = t - (phase + beat * period);
    if (w >= strongest * 0.05) { first = Math.min(first, t); last = Math.max(last, t); }
    if (Math.abs(residual) >= tol) continue;
    const fit = w * (1 - (residual / tol) ** 2);
    sum += fit * residual; matched += fit;
    if (w >= strongest * 0.05) { beats.add(beat); earliest = Math.min(earliest, beat); }
  }
  const coverage = Math.min(1, beats.size / (1 + Math.round((last - first) / period)));
  const support = matched / total;
  if (beats.size < 4 || coverage < 0.30 || support < 0.32) return null;
  return { offsetMs: Math.max(0, (phase + earliest * period + sum / matched) * 1000),
    confidence: support * coverage };
}
export function analyzeBpm(channel, sampleRate, min = 60, max = 200, options = {}) {
  if (!channel || !Number.isSafeInteger(channel.length) || channel.length < FFT_SIZE ||
      !Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) return null;
  min = Math.max(10, min); max = Math.min(600, max);
  if (max < min) return null;
  const notify = (stage, progress) => {
    options?.check?.();
    options?.onProgress?.(stage, Math.max(0, Math.min(1, progress)));
  };
  notify('onsets', 0);
  const data = extractOnsets(channel, sampleRate, notify);
  if (!data) return null;
  const { onset, rate, events, seconds } = data;
  notify('candidates', 0);
  const low = Math.max(2, Math.floor(60 * rate / max));
  const high = Math.min(onset.length - 2, Math.ceil(60 * rate / min));
  const correlations = new Float64Array(high + 2), seeds = [min, max];
  for (let lag = low; lag <= high; lag++) {
    correlations[lag] = correlation(onset, lag);
    if ((lag & 31) === 0) notify('candidates', 0.5 * (lag - low) / Math.max(1, high - low));
  }
  const peaks = [];
  for (let lag = low; lag <= high; lag++) {
    if (correlations[lag] <= 0 || correlations[lag] < correlations[lag - 1] || correlations[lag] < correlations[lag + 1]) continue;
    const denominator = correlations[lag - 1] - 2 * correlations[lag] + correlations[lag + 1];
    const delta = denominator ? Math.max(-0.5, Math.min(0.5, 0.5 * (correlations[lag - 1] - correlations[lag + 1]) / denominator)) : 0;
    peaks.push({ bpm: 60 * rate / (lag + delta), score: correlations[lag] });
  }
  peaks.sort((a, b) => b.score - a.score);
  for (const peak of peaks.slice(0, 24)) for (const factor of [0.5, 2 / 3, 1, 1.5, 2, 3]) seeds.push(peak.bpm * factor);
  const intervals = new Map();
  for (let i = 0; i < events.length; i++) {
    for (let j = i + 1; j < Math.min(events.length, i + 9); j++) {
      const elapsed = events[j].time - events[i].time;
      if (elapsed > 6) break;
      for (let beats = 1; beats <= 4; beats++) {
        const bpm = 60 * beats / elapsed;
        if (bpm < min || bpm > max) continue;
        const key = Math.round(bpm * 2) / 2;
        intervals.set(key, (intervals.get(key) || 0) + Math.sqrt(events[i].weight * events[j].weight) / (j - i));
      }
    }
    if ((i & 255) === 0) notify('candidates', 0.5 + 0.5 * i / events.length);
  }
  seeds.push(...[...intervals].sort((a, b) => b[1] - a[1]).slice(0, 32).map(e => e[0]));
  const coarse = new Map();
  for (const seed of seeds) {
    if (seed < min || seed > max) continue;
    const key = Math.round(seed * 10) / 10;
    if (!coarse.has(key)) coarse.set(key, { bpm: seed, score: pulseScore(events, seed) });
  }
  const ranked = [...coarse.values()].sort((a, b) => b.score - a.score);
  const refined = [];
  for (let i = 0; i < Math.min(16, ranked.length); i++) {
    const seed = ranked[i];
    let best = seed;
    const radius = Math.max(0.6, seed.bpm * 0.012);
    for (let j = -16; j <= 16; j++) {
      const bpm = seed.bpm + radius * j / 16;
      if (bpm < min || bpm > max) continue;
      const score = pulseScore(events, bpm);
      if (score > best.score) best = { bpm, score };
    }
    refined.push(best); notify('scoring', (i + 1) / Math.min(16, ranked.length));
  }
  refined.sort((a, b) => b.score - a.score);
  const top = refined[0];
  if (!top || !(top.score > 0.02)) return null;
  const candidates = [top.bpm];
  for (const entry of refined.concat(ranked).sort((a, b) => b.score - a.score)) {
    if (candidates.length >= 4) break;
    if (!candidates.some(bpm => Math.abs(bpm - entry.bpm) < Math.max(1, bpm * 0.015))) candidates.push(entry.bpm);
  }
  const runner = refined.find(entry => Math.abs(entry.bpm - top.bpm) > top.bpm * 0.04);
  notify('scoring', 1);
  return { bpm: top.bpm, candidates, confidence: runner ? Math.max(0, Math.min(1, (top.score - runner.score) / top.score)) : 1,
    analyzedSeconds: seconds, phaseData: data.phaseData };
}
export function estimateBpm(channel, sampleRate, min = 60, max = 200, options) {
  return analyzeBpm(channel, sampleRate, min, max, options)?.bpm ?? null;
}
