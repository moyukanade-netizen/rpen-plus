import { snapSamplePoint } from './sampling-grid.mjs';
export function samplingViewGrid(view, settings, { mode = 'cartesian', positionScale = { x: 1, y: 1 }, origin = { x: 0, y: 0 }, center = { x: 0, y: 0 } } = {}) {
  const { width, height } = view.rectangle;
  const screen = p => view.screen({ x: p.x, y: -p.y });
  if (mode === 'polar') {
    const p = screen(center), radius = Math.max(50, Math.min(width, height) * .35), step = Math.max(2, settings.angleStep);
    const rays = [];
    for (let degree = 0; degree < 360; degree += step) {
      const angle = degree * Math.PI / 180;
      rays.push({ id: `polar:ray:${degree}`, a: p, b: { x: p.x + Math.cos(angle) * radius, y: p.y + Math.sin(angle) * radius } });
    }
    return { mode, center: p, radius, rays, lines: [] };
  }
  const base = settings.coordinates === 'delta' ? origin : { x: 0, y: 0 };
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => { const p = view.world({ x, y }); return { x: p.x, y: -p.y }; });
  const bounds = Object.fromEntries(['x', 'y'].map(axis => [axis, [Math.min(...corners.map(p => p[axis])), Math.max(...corners.map(p => p[axis]))]]));
  const lines = [], steps = {};
  for (const axis of ['x', 'y']) {
    const unit = settings[axis === 'x' ? 'stepX' : 'stepY'] * positionScale[axis];
    const p = screen(base), q = screen({ ...base, [axis]: base[axis] + unit });
    const step = unit * Math.max(1, Math.ceil(14 / Math.max(1e-8, Math.hypot(q.x - p.x, q.y - p.y))));
    steps[axis] = step;
    for (let i = Math.ceil((bounds[axis][0] - base[axis]) / step), n = 0; i <= Math.floor((bounds[axis][1] - base[axis]) / step) && n < 1000; i++, n++) {
      const value = base[axis] + i * step;
      const a = axis === 'x' ? { x: value, y: bounds.y[0] } : { x: bounds.x[0], y: value };
      const b = axis === 'x' ? { x: value, y: bounds.y[1] } : { x: bounds.x[1], y: value };
      lines.push({ id: `grid:${axis}:${value}`, axis, value, a: screen(a), b: screen(b) });
    }
  }
  return { mode, lines, steps, origin: base };
}
function closestOnSegment(point, line) {
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((point.x - line.a.x) * dx + (point.y - line.a.y) * dy) / length)) : 0;
  return { x: line.a.x + dx * t, y: line.a.y + dy * t };
}
export function snapSamplingViewPoint(point, { view, geometry, settings, targets = [], previous, free = false } = {}) {
  if (free) return { ...point, guides: [] };
  const objects = snapSamplePoint(point, { settings: { ...settings, gridSnap: false }, targets, scale: view.scale, previous });
  if (!settings.gridSnap || (geometry.mode === 'polar' && objects.guides.length)) return objects;
  const screen = view.screen({ x: objects.x, y: -objects.y }), guides = [...objects.guides];
  let result = { ...screen };
  const distance = p => Math.hypot(p.x - screen.x, p.y - screen.y);
  const limit = id => settings.distance * (previous?.guides?.some(g => g.id === id) ? 1.5 : 1);
  if (geometry.mode === 'polar') {
    const ray = geometry.rays.map(line => ({ ...line, point: closestOnSegment(screen, line) })).filter(line => distance(line.point) <= limit(line.id)).sort((a, b) => distance(a.point) - distance(b.point))[0];
    const dx = screen.x - geometry.center.x, dy = screen.y - geometry.center.y, length = Math.hypot(dx, dy);
    const ring = length > 1e-8 ? { x: geometry.center.x + dx / length * geometry.radius, y: geometry.center.y + dy / length * geometry.radius } : null;
    const ringNear = ring && distance(ring) <= limit('polar:ring');
    if (ray && ringNear && distance(ray.b) <= Math.max(limit(ray.id), limit('polar:ring'))) {
      result = ray.b; guides.push({ id: ray.id, grid: true }, { id: 'polar:ring', grid: true });
    } else if (ray && (!ringNear || distance(ray.point) <= distance(ring))) {
      result = ray.point; guides.push({ id: ray.id, grid: true });
    } else if (ringNear) { result = ring; guides.push({ id: 'polar:ring', grid: true }); }
  } else {
    for (const axis of ['x', 'y']) {
      if (objects.guides.some(guide => guide.axis === axis)) continue;
      const best = geometry.lines.filter(line => line.axis === axis).map(line => ({ ...line, point: closestOnSegment(screen, line) })).filter(line => distance(line.point) <= limit(line.id)).sort((a, b) => distance(a.point) - distance(b.point))[0];
      if (best) { result[axis] = best.point[axis]; guides.push({ id: best.id, axis, [axis]: best.value, grid: true }); }
    }
  }
  const world = view.world(result);
  return { x: world.x, y: -world.y, guides };
}
export function drawSamplingViewGrid(context, geometry, settings) {
  if (!settings.grid) return;
  context.save(); context.lineWidth = 1; context.setLineDash([]); context.strokeStyle = `rgba(160,181,205,${settings.strength})`;
  if (geometry.mode === 'polar') { context.beginPath(); context.arc(geometry.center.x, geometry.center.y, geometry.radius, 0, Math.PI * 2); context.stroke(); }
  for (const line of geometry.mode === 'polar' ? geometry.rays : geometry.lines) { context.beginPath(); context.moveTo(line.a.x, line.a.y); context.lineTo(line.b.x, line.b.y); context.stroke(); }
  context.restore();
}
