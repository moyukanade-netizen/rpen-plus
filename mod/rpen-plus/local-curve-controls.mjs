import { assertAnimationCurve, compileAnimationCurve, linearCurve } from './local-animation-curve.mjs';
export const easeCurve = () => ({ version: 1, name: 'Ease', nodes: [
  { x: 0, y: 0, mode: 'corner', out: [0.25, 0.1] },
  { x: 1, y: 1, mode: 'corner', in: [0.25, 1] },
] });
export function parseCurveJSON(text) {
  return assertAnimationCurve(JSON.parse(text));
}
export function createCustomEasingControls(event, change, options = {}) {
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  const group = node('details');
  group.open = true;
  group.append(node('summary', '本地自定义曲线 · JSON 节点/控制柄编辑器'));
  group.append(node('p', '编辑完整原生曲线 JSON：version:1，2–256 个递增节点；首尾为 (0,0)/(1,1)。mode 支持 auto/smooth/corner/linear/hold，in/out 为绝对坐标 [x,y]。此处为本地 JSON 编辑器，不含宿主浮动工作区、拖动控制柄、模板库或播放预览。'));
  const toolbar = node('div'), input = node('textarea'), status = node('output');
  input.rows = 14;
  input.spellcheck = false;
  input.style.width = '100%';
  input.style.boxSizing = 'border-box';
  input.setAttribute('aria-label', '自定义曲线完整 JSON（包含节点及绝对控制柄）');
  input.value = JSON.stringify(event.customEasing?.curve ?? linearCurve(), null, 2);
  status.setAttribute('role', 'status');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 320 160');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '曲线采样预览（纵轴随数值范围缩放）');
  svg.style.width = '100%';
  svg.style.maxHeight = '180px';
  const preview = curve => {
    const compiled = compileAnimationCurve(curve), range = compiled.range();
    const min = Math.min(0, range.min), max = Math.max(1, range.max), scale = max - min;
    const y = value => 148 - (value - min) / scale * 136;
    const path = document.createElementNS(svg.namespaceURI, 'path');
    let d = '';
    for (let i = 0; i <= 256; i++) d += `${i ? ' L' : 'M'}${12 + i / 256 * 296},${y(compiled.value(i / 256))}`;
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    svg.replaceChildren(path);
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = `采样预览；纵轴 ${min} ～ ${max}。hold 跳变或极窄变化以实际编译结果为准。`;
    svg.prepend(title);
  };
  const validate = () => {
    try {
      const curve = parseCurveJSON(input.value);
      preview(curve);
      status.textContent = `验证通过：${curve.nodes.length} 个节点。点击“应用曲线”后用于生成。`;
      return curve;
    } catch (error) {
      status.textContent = `无效曲线：${error.message}`;
      svg.replaceChildren();
      throw error;
    }
  };
  const report = error => options.report?.(error);
  for (const [label, make] of [['线性模板', linearCurve], ['Ease 模板', easeCurve]]) {
    const button = node('button', label);
    button.type = 'button';
    button.onclick = () => { input.value = JSON.stringify(make(), null, 2); validate(); };
    toolbar.append(button);
  }
  const check = node('button', '验证 / 预览'), apply = node('button', '应用曲线');
  check.type = apply.type = 'button';
  check.onclick = () => { try { validate(); } catch (error) { report(error); } };
  apply.onclick = () => {
    try {
      const curve = validate();
      change(current => ({ ...current, customEasing: { ...current.customEasing, curve: structuredClone(curve) } }));
    } catch (error) { report(error); }
  };
  input.addEventListener('input', () => { status.textContent = 'JSON 已修改，尚未应用；请验证并应用。'; svg.replaceChildren(); });
  for (const type of ['keydown', 'keyup']) input.addEventListener(type, event => event.stopPropagation());
  toolbar.append(check, apply);
  group.append(toolbar, input, status, svg);
  try { validate(); } catch (error) { report(error); }
  return group;
}
