function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = -2 * Math.PI / len;
    const half = len >> 1;
    for (let start = 0; start < n; start += len) {
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(angle * k), wi = Math.sin(angle * k);
        const ar = re[start + k], ai = im[start + k];
        const br = re[start + k + half], bi = im[start + k + half];
        const vr = br * wr - bi * wi, vi = br * wi + bi * wr;
        re[start + k] = ar + vr; im[start + k] = ai + vi;
        re[start + k + half] = ar - vr; im[start + k + half] = ai - vi;
      }
    }
  }
}
function spectralFlux(channel, sampleRate) {
  const size = 1024, hop = 512, bins = size >> 1;
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1));
  const frames = Math.max(0, Math.floor((channel.length - size) / hop));
  const flux = new Float32Array(Math.max(0, frames));
  const previous = new Float32Array(bins);
  const re = new Float32Array(size), im = new Float32Array(size);
  for (let frame = 0; frame < frames; frame++) {
    const offset = frame * hop;
    for (let i = 0; i < size; i++) { re[i] = channel[offset + i] * window[i]; im[i] = 0; }
    fft(re, im);
    let sum = 0;
    for (let bin = 1; bin < bins; bin++) {
      const magnitude = Math.log1p(Math.hypot(re[bin], im[bin]));
      const delta = magnitude - previous[bin];
      if (delta > 0) sum += delta;
      previous[bin] = magnitude;
    }
    flux[frame] = sum;
  }
  return { flux, rate: sampleRate / hop, frames };
}
function normalise(flux) {
  const size = 4;
  const out = new Float32Array(flux.length);
  for (let index = 0; index < flux.length; index++) {
    let sum = 0, count = 0;
    for (let offset = -size; offset <= size; offset++) {
      const at = index + offset;
      if (at < 0 || at >= flux.length) continue;
      sum += flux[at]; count++;
    }
    out[index] = Math.max(0, flux[index] - sum / Math.max(1, count));
  }
  return out;
}
function autocorrelation(flux, maxLag) {
  const scores = new Float32Array(maxLag + 2);
  for (let lag = 2; lag <= maxLag; lag++) {
    let sum = 0;
    for (let index = lag; index < flux.length; index++) sum += flux[index] * flux[index - lag];
    scores[lag] = sum / Math.max(1, flux.length - lag);
  }
  return scores;
}
function combScore(flux, rate, bpm) {
  const period = 60 * rate / bpm;
  let sum = 0, count = 0;
  for (let position = period; position < flux.length - 1; position += period) {
    const index = Math.round(position);
    let peak = 0;
    for (let offset = -2; offset <= 2; offset++) peak = Math.max(peak, flux[index + offset] ?? 0);
    sum += peak;
    count++;
  }
  return count ? sum / count : 0;
}
export function analyzeBpm(channel, sampleRate, min = 60, max = 200) {
  if(!channel||!Number.isInteger(channel.length)||channel.length<1024||!Number.isFinite(sampleRate)||sampleRate<=0||!Number.isFinite(min)||!Number.isFinite(max)||min<=0||max<min)return null;
  for(let i=0;i<channel.length;i++)if(!Number.isFinite(channel[i]))return null;
  const { flux, rate, frames } = spectralFlux(channel, sampleRate);
  if (frames < 64) return null;
  const onset = normalise(flux);
  const maxLag = Math.min(frames - 2, Math.ceil(60 * rate / min));
  if (maxLag < 4) return null;
  const scores = autocorrelation(onset, maxLag);
  let best = 0;
  for (let lag = 2; lag <= maxLag; lag++) if (scores[lag] > best) best = scores[lag];
  if (best <= 0) return null;
  const peaks = [];
  for (let lag = 3; lag < maxLag; lag++) {
    if (scores[lag] < best * 0.45) continue;
    if (scores[lag] < scores[lag - 1] || scores[lag] < scores[lag + 1]) continue;
    let delta = 0;
    const denominator = scores[lag - 1] - 2 * scores[lag] + scores[lag + 1];
    if (denominator !== 0) delta = 0.5 * (scores[lag - 1] - scores[lag + 1]) / denominator;
    if (!Number.isFinite(delta) || Math.abs(delta) > 0.5) delta = 0;
    peaks.push({ bpm: 60 * rate / (lag + delta), score: scores[lag] });
  }
  if (!peaks.length) return null;
  const prior = bpm => Math.exp(-0.5 * Math.pow(Math.log2(bpm / 130) / 0.85, 2));
  const variants = new Map();
  for (const peak of peaks.slice(0, 20)) {
    for (const factor of [0.5, 1, 2]) {
      const value = peak.bpm * factor;
      if (value < min || value > max) continue;
      const key = Math.round(value * 2) / 2;
      const raw = combScore(onset, rate, key);
      const score = raw * prior(key);
      const existing = variants.get(key);
      if (!existing || existing.score < score) variants.set(key, { bpm: key, raw, score });
    }
  }
  const ranked = [...variants.values()].sort((a, b) => b.score - a.score);
  const top = ranked[0];
  if(!top||!Number.isFinite(top.bpm))return null;
  let pick = top.bpm;
  const original = pick;
  if (pick < 120) {
    if (pick * 2 <= max) pick = pick * 2;
  } else {
    const near = ranked.filter(entry => entry.raw >= top.raw * 0.8).sort((left, right) => right.bpm - left.bpm);
    if (near.length) pick = near[0].bpm;
  }
  const snap = value => {
    const five = Math.round(value / 5) * 5;
    return five >= min && five <= max && Math.abs(value - five) <= 1.2 ? five : value;
  };
  pick = snap(pick);
  for (const factor of [3, 2]) {
    const up = pick * factor;
    if (up < min || up > max) continue;
    if (combScore(onset, rate, up) >= combScore(onset, rate, pick) * 0.7) { pick = up; break; }
  }
  pick = snap(pick);
  let bestScore = combScore(onset, rate, pick);
  for (let candidate = Math.round(pick) - 3; candidate <= Math.round(pick) + 3; candidate++) {
    if (candidate < min || candidate > max) continue;
    const score = combScore(onset, rate, candidate);
    if (score > bestScore * 1.02) { bestScore = score; pick = candidate; }
  }
  pick = snap(pick);
  const candidates = [pick];
  if (Math.abs(original - pick) > 0.01) candidates.push(original);
  for (const entry of ranked) {
    if (candidates.length >= 4) break;
    if (candidates.some(value => Math.abs(value - entry.bpm) < 1.5)) continue;
    candidates.push(entry.bpm);
  }
  return { bpm: pick, candidates };
}
export function estimateBpm(channel, sampleRate, min = 60, max = 200) {
  const result = analyzeBpm(channel, sampleRate, min, max);
  return result ? result.bpm : null;
}
