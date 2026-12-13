import { Preview } from '@rpen/ui/preview.mjs';
import { NotePreview } from '@rpen/core/note-preview.mjs';
import { textureInViewport } from '@rpen/ui/preview-background.mjs';
import { lineGuides, mergeGuides, formatLineNumbers } from '@rpen/core/preview-guides.mjs';
import { previewGpuInteropReason, rebasePreviewLayer, registerPreviewDrawLayer } from './preview-controls.mjs';
import { createStoryboardGuideRenderer } from './storyboard-guides.mjs';
import { installDenseScene } from './dense-scene.mjs';
import { sampleStoryboardLine } from './storyboard-tracks.mjs';
import { DEFAULT_LINE_WIDTH, DEFAULT_LINE_HEIGHT } from '@rpen/core/visual-constants.mjs';

const nativeDraw = Preview.prototype.draw;
const nativeScene = Preview.prototype.drawScene;
const nativeGuides = Preview.prototype.drawGuides;
const nativeHits = Preview.prototype.drawHits;
const nativeRuntime = NotePreview.prototype.runtime;

// Native Canvas2D line pass without the per-line empty note queries, transforms,
// hold/note passes and hit lookups. World sampling and guide geometry stay native.
export function installStoryboardScene(api, { guides = true, sampling = true } = {}) {
  const preview = api.editor?.preview;
  let fast = 0, fallback = 0, guideFrames = 0, samplingFrame = false, offSampling;
  const reasons = {};
  const miss = reason => { fallback++; reasons[reason]=(reasons[reason]??0)+1; };
  let unavailable;
  const stats = () => ({ fast, fallback, guideFrames, sampleFast: offSampling?.stats().fast ?? 0, reasons:{...reasons}, unavailable });
  const renderGuides = createStoryboardGuideRenderer(mergeGuides, formatLineNumbers);
  function drawGuides(context, scale, selectedLine) {
    if (this.guides?.length < 512 || !this.guideTextCache || (!this.lineNumbers && !this.lineArrows)) return nativeGuides.apply(this, arguments);
    guideFrames++;
    return renderGuides.call(this, context, scale, selectedLine);
  }
  if (!preview || typeof api.patch !== 'function' || typeof preview.draw !== 'function' || !nativeRuntime || !nativeHits) { unavailable='unsupported-host'; return Object.assign(() => {}, { stats }); }
  function renderScene(context, chart, tempo, seconds, selectedLine, frame) {
    const lines = this.scene?.lines;
    if (this !== preview || !this.visible || !this.allLines || this.spatialForeground || this.viewportOverflow || this.largeChartView || frame.center ||
        this.drawHits !== nativeHits || this.noteDraft?.runtime !== nativeRuntime || this.noteOverrides?.size || this.noteDraft?.runtimes?.size ||
        this.scene?.chart !== chart || !Array.isArray(lines) || lines.length < 512 || frame.states?.length !== lines.length ||
        !Array.isArray(this.passes) || !lines.every(runtime => Array.isArray(runtime?.notes) && !runtime.notes.length)) {
      miss('scene-state');
      return nativeScene.apply(this, arguments);
    }
    const { width, height, viewport, scale, states, renderViewport = viewport } = frame;
    const chartLines = chart.judgeLineList;
    this.guides = lineGuides(this.forceLineOpacity ? states.map(state => ({ ...state, alpha: 255 })) : states, chartLines, this.scene.order, width, height, scale);
    this.noteHitAreas = [];
    this.noteCenters?.clear();
    const ox = width / 2, oy = height / 2, packColor = this.skin?.resourcePack?.perfectColor;
    const force = this.forceLineOpacity;
    for (const pass of this.passes) {
      if (pass.kind !== 'line') continue;
      const index = pass.index, state = states[index], line = lines[index].line;
      if ((!force && (chartLines[index].attachUI || state.alpha <= 0)) || state.scaleX === 0 || state.scaleY === 0) continue;
      const isDefault = !line.Texture || line.Texture === 'line.png';
      const text = line.extended?.textEvents?.length;
      if (!text) {
        const texture = isDefault ? { naturalWidth: DEFAULT_LINE_WIDTH, naturalHeight: this.defaultLineThickness?.(line) ?? DEFAULT_LINE_HEIGHT * this.lineScale }
          : this.images?.describe?.(line.Texture) ?? this.images?.images.get(line.Texture);
        if (!texture || texture.naturalWidth && !textureInViewport(texture, line, state, width, height, scale, renderViewport)) continue;
      }
      const usePackColor = packColor && isDefault && !line.attachUI && !text && !line.extended?.colorEvents?.length;
      context.save();
      context.translate(ox + state.x * scale, oy - state.y * scale);
      context.rotate(state.rotation * Math.PI / 180);
      try {
        this.drawLine(context, line, { ...state, ...(usePackColor ? { color: packColor.rgb, alpha: state.alpha * packColor.alpha } : {}),
          ...(force ? { alpha: 255 } : {}), ...(this.lineTint && index === selectedLine ? { color: [0, 200, 0] } : {}) }, scale);
      } finally { context.restore(); }
    }
    fast++;
  }
  let disposed = false;
  const off = api.patch(preview, 'draw', original => registerPreviewDrawLayer(preview, function (chart, ...args) {
    if (disposed || this !== preview || !this.visible) return original.call(this, chart, ...args);
    const reason = this.viewportOverflow !== false ? 'overflow' : this.spatialForeground || this.largeChartView || !this.allLines ? 'unsupported-view' :
      previewGpuInteropReason(this,'draw',original,nativeDraw) || previewGpuInteropReason(this,'drawScene',this.drawScene,nativeScene) ||
      ((chart?.judgeLineList?.length ?? 0)<512 ? 'small-scene' : chart.judgeLineList.some(line=>line.notes?.length) ? 'has-notes' : null);
    if (reason) { miss(reason); return original.call(this, chart, ...args); }
    const sceneDraw = rebasePreviewLayer(this,'drawScene',this.drawScene,nativeScene,renderScene);
    if (!sceneDraw) { miss('unknown-wrapper'); return original.call(this, chart, ...args); }
    const guideDraw = guides && rebasePreviewLayer(this,'drawGuides',this.drawGuides,nativeGuides,drawGuides);
    const enableGuides = Boolean(guideDraw);
    const previousScene = Object.getOwnPropertyDescriptor(this, 'drawScene');
    const previousGuides = enableGuides && Object.getOwnPropertyDescriptor(this, 'drawGuides');
    try {
      samplingFrame = !this.noteOverrides?.size;
      Object.defineProperty(this, 'drawScene', { value: sceneDraw, writable: true, configurable: true });
      if (enableGuides) Object.defineProperty(this, 'drawGuides', { value: guideDraw, writable: true, configurable: true });
      return original.call(this, chart, ...args);
    } finally {
      samplingFrame = false;
      if (this.drawScene === sceneDraw) {
        if (previousScene) Object.defineProperty(this, 'drawScene', previousScene);
        else delete this.drawScene;
      }
      if (enableGuides && this.drawGuides === guideDraw) {
        if (previousGuides) Object.defineProperty(this, 'drawGuides', previousGuides);
        else delete this.drawGuides;
      }
    }
  }, original));
  try { if (sampling) offSampling = installDenseScene(api, { sampleLine: sampleStoryboardLine, enabled: () => samplingFrame }); }
  catch (error) { off(); throw error; }
  return Object.assign(() => { if (disposed) return; disposed = true; offSampling?.(); off(); renderGuides.clear?.(preview); }, { stats });
}
