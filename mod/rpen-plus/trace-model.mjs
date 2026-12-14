// Geometry and playback clocks are independent: only music mode reads t.
function locate(nodes, key, value) {
  let lo = 0, hi = nodes.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (nodes[mid][key] <= value) lo = mid;
    else hi = mid - 1;
  }
  const a = nodes[lo], b = nodes[lo + 1];
  if (!b || value <= a[key]) return a;
  const u = (value - a[key]) / (b[key] - a[key]);
  return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y),
    s: a.s + u * (b.s - a.s) };
}

// Gaussian in arc-length space, not pointer-event index. Use mirrored linear
// extensions at each pinned endpoint so even very short strokes stay anchored.
function smooth(nodes, radius) {
  const total = nodes.at(-1).s;
  if (!radius || !total) return nodes;
  const step = Math.max(1, total / 32768, radius / 64);
  const width = Math.min(64, Math.ceil(radius / step));
  const weights = Array.from({ length: width + 1 }, (_, i) => Math.exp(-4.5 * (i / width) ** 2));
  const output = [nodes[0]];
  let start = 0;
  for (let end = 1; end < nodes.length; end++) {
    if (!nodes[end].corner && end !== nodes.length - 1) continue;
    const a = nodes[start], b = nodes[end], length = b.s - a.s;
    if (length > 0 && end > start + 1) {
      const n = Math.ceil(length / step);
      const grid = Array.from({ length: n + 1 }, (_, i) => locate(nodes, 's', a.s + length * i / n));
      for (let i = 1; i < n; i++) {
        let {x, y, s} = grid[i], sum = 1;
        for (let j = 1; j <= Math.min(width, n); j++) {
          const left = grid[Math.abs(i - j)], right = grid[n - Math.abs(n - i - j)];
          const w = weights[j];
          x += w * ((i < j ? 2 * a.x - left.x : left.x) + (i + j > n ? 2 * b.x - right.x : right.x));
          y += w * ((i < j ? 2 * a.y - left.y : left.y) + (i + j > n ? 2 * b.y - right.y : right.y));
          sum += 2 * w;
        }
        output.push({ x: x / sum, y: y / sum, s });
      }
    }
    output.push(b);
    start = end;
  }
  return output;
}

export function traceSamples(points, { count, radius = 0, music = false, ease = u => u, offset = 0 }) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000000) throw new RangeError('Invalid trace count');
  if (!points.length || !Number.isFinite(radius) || radius < 0 || !Number.isFinite(offset)) throw new RangeError('Invalid trace inputs');
  let s = 0;
  const nodes = points.map(({ x, y, t, corner }, i) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || (music && (!Number.isFinite(t) || (i && t < points[i - 1].t)))) throw new RangeError('Invalid trace point');
    if (i) s += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
    return { x, y, t, corner, s };
  });
  const path = smooth(nodes, radius);
  let length = 0;
  for (let i = 0; i < path.length; i++) {
    if (i) length += Math.hypot(path[i].x - path[i-1].x, path[i].y - path[i-1].y);
    path[i].distance = length;
  }
  const result = [];
  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const progress = music || !i || i === count ? u : ease(u);
    if (!Number.isFinite(progress)) throw new RangeError('Invalid trace easing');
    const {x, y} = music ? locate(path, 's', locate(nodes, 't', u).s)
      : locate(path, 'distance', length * Math.min(1, Math.max(0, progress)));
    result.push({ x, y, angle: offset });
  }
  let previous;
  for (let i = 0; i <= count; i++) {
    const a = result[Math.max(0, i - 1)], b = result[Math.min(count, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.hypot(dx, dy) > 1e-9) {
      const raw = -Math.atan2(dy, dx) * 180 / Math.PI;
      if (previous === undefined) {
        previous = raw;
        for (let j = 0; j < i; j++) result[j].angle = raw + offset;
      } else previous = raw + 360 * Math.round((previous - raw) / 360);
    }
    result[i].angle = (previous ?? 0) + offset;
  }
  return result;
}
