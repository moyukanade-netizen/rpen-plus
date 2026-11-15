// Adapted from RPENext0.14.0 NoiseAreaEditor.drawTimeline (PolyForm-Noncommercial-1.0.0)
// https://github.com/kclg-YSJ/rpe-next — only dense grid enumeration changed.
import{beatValue,fromNumber}from'@rpen/core/beat.mjs';
import{NOISE_TRACKS}from'@rpen/core/noise-areas.mjs';
import{eventDisplayIndex,selectedEventGroups}from'@rpen/ui/event-display-index.mjs';
import{drawEventCurve,drawEventCurveBatch}from'@rpen/ui/event-curve.mjs';
import{drawEditorJudgement,editorJudgementWidth}from'@rpen/ui/editor-judgement.mjs';
import{boundedGridIndices}from'./grid-lanes.mjs';
const HEADER_HEIGHT=0,AREA_BAR_WIDTH=60;
const colors=['#e5ab66','#82b8df','#b1b0e4','#e9a4b0','#86c3aa','#d0bd7b'];
const readyFlashValue=value=>typeof value==='boolean'?(value?.5:0):Number.isFinite(value)?Math.max(0,value):.5;
const durationText=value=>String(Math.round(Math.max(0,Number(value)||0)*1000)/1000);
const t=(key,p={})=>key==='noise-area.s3a2d2c2'?'噪域':key==='noise-area.sd7b34fd'?'未选择噪域':key==='noise-area.se62118e'?'预备 '+p.p0:key==='noise-area.s3c7509f'?'激活':key==='noise-area.se2f1ca6'?`${p.p0} 个噪域 · ${p.p1}`:key;
export function drawDenseNoise(context, width, height, layout) {
    const { timeline } = this.context;
    const lower=this.beatAt(height,false),upper=this.beatAt(HEADER_HEIGHT,false),minBeat=Math.min(lower,upper),maxBeat=Math.max(lower,upper),budget=Math.max(16,Math.min(4000,Math.ceil(height/4))),stride=Math.max(1,Math.ceil((maxBeat-minBeat)*timeline.division/budget)),step=stride/timeline.division,first=Math.ceil(minBeat/step)*step,ticks=new Map();
    for(let i=0;i<=budget+2;i++){const beat=first+i*step;if(beat>maxBeat)break;if(Number.isFinite(beat))ticks.set(beat,false);}
    const majorStep=Math.max(1,Math.ceil((maxBeat-minBeat)/budget)),majorFirst=Math.ceil(minBeat/majorStep)*majorStep;for(let i=0;i<=budget+2;i++){const beat=majorFirst+i*majorStep;if(beat>maxBeat)break;if(Number.isFinite(beat))ticks.set(beat,true);}
    context.font = '12px sans-serif';
    for (const [beat,major] of [...ticks].sort((a,b)=>a[0]-b[0])) {
      const vertical = this.y(beat);
      context.strokeStyle = major ? '#8f909577' : '#75777c3d'; context.lineWidth = major ? 2 : 1; context.beginPath(); context.moveTo(0, vertical); context.lineTo(width, vertical); context.stroke();
      if (major) { context.fillStyle = '#d0d0d4'; context.fillText(String(beat), layout.split + 2, vertical - 3); }
    }
    context.lineWidth = 1;
    for (const index of boundedGridIndices(timeline.gridCount, Math.max(1,layout.split-24))) { const horizontal = 12 + index * (layout.split - 24) / timeline.gridCount; context.strokeStyle = '#71767c35'; context.beginPath(); context.moveTo(horizontal, HEADER_HEIGHT); context.lineTo(horizontal, height); context.stroke(); }
    for (let index = 0; index <= 6; index++) { const horizontal = layout.eventLeft + index * layout.eventWidth; context.strokeStyle = '#7f838755'; context.beginPath(); context.moveTo(horizontal, HEADER_HEIGHT); context.lineTo(horizontal, height); context.stroke(); }
    this.rects = [];
    const drawEntry = (entry, index, type, x, entryWidth, ghost = false, seamless = false, range = null, clipped = false, curveBatches = null) => {
      const start = beatValue(entry[type ? 'startTime' : 'appearTime']); const end = beatValue(entry[type ? 'endTime' : 'disappearTime']);
      const head = this.y(start); const tail = this.y(end); const top = Math.min(head, tail); const bottom = Math.max(head, tail); const entryHeight = Math.max(5, bottom - top);
      const rect = { x, y: top, width: entryWidth, height: entryHeight, index, type, head, tail, start, end };
      if (bottom < HEADER_HEIGHT || top > height || x + entryWidth < (type ? layout.eventLeft : 0) || x > (type ? width : layout.split)) return;
      if (!ghost) this.rects.push(rect);
      const selected = this.selection.has(type ? type + ':' + index : 'area:' + index);
      const color = type ? selected ? '#6de9a4' : colors[NOISE_TRACKS.findIndex(track => track[0] === type)] : entry.isInvert ? selected ? '#d7b2ff' : '#aa8cdb' : selected ? '#6de9a4' : '#c97c7c';
      const hovered = !ghost && this.hover?.index === index && this.hover?.type === type;
      if (seamless && !hovered && type !== 'activeIntervals') {
        if (timeline.drawEventCurves !== false && layout.eventWidth >= (timeline.eventCurveThreshold ?? 24)) {
          if (!curveBatches.has(range)) curveBatches.set(range, []);
          curveBatches.get(range).push({ event: entry, range, startY: head, endY: tail });
        }
        return;
      }
      if (!clipped) { context.save(); context.beginPath(); context.rect(type ? layout.eventLeft : 0, HEADER_HEIGHT, type ? width - layout.eventLeft : layout.split, height - HEADER_HEIGHT); context.clip(); }
      context.globalAlpha = ghost ? 0.4 : 1; context.fillStyle = color + (hovered && this.hover.kind === 'move' ? '75' : '40'); context.strokeStyle = hovered ? '#fff1d2' : color; context.lineWidth = selected || hovered ? 2 : 1; if (ghost) context.setLineDash([4, 3]);
      if (!seamless || hovered) { context.fillRect(x, top, entryWidth, entryHeight); context.strokeRect(x, top, entryWidth, entryHeight); }
      if (!type && !ghost) this.drawDistribution(context, entry, x, entryWidth, top, bottom);
      context.fillStyle = color; if (!seamless || hovered) { context.fillRect(x, head - 2, entryWidth, 4); context.fillRect(x, tail - 2, entryWidth, 4); }
      if (hovered && this.hover.kind !== 'move') { context.fillStyle = '#fff1d2'; context.fillRect(x - 2, (this.hover.kind === 'start' ? head : tail) - 4, entryWidth + 4, 8); }
      context.font = '12px sans-serif'; context.textAlign = 'center';
      if (!type) context.fillText((entry.Name || t('noise-area.s3a2d2c2') + index) + (entry.isInvert ? ' ⊕' : ''), x + entryWidth / 2, Math.max(HEADER_HEIGHT + 16, Math.min(height - 12, top + 18)), Math.max(1, entryWidth - 4));
      else if (type === 'activeIntervals') context.fillText(readyFlashValue(entry.readyFlash) > 0 ? t('noise-area.se62118e', { p0: durationText(readyFlashValue(entry.readyFlash)) }) : t('noise-area.s3c7509f'), x + entryWidth / 2, Math.max(HEADER_HEIGHT + 16, top + 18), Math.max(1, entryWidth - 4));
      else if (timeline.drawEventCurves !== false && layout.eventWidth >= (timeline.eventCurveThreshold ?? 24)) {
        drawEventCurve(context, entry, range, { x, y: Math.max(HEADER_HEIGHT, top), width: entryWidth, height: Math.max(2, Math.min(height, bottom) - Math.max(HEADER_HEIGHT, top)) }, head, tail);
      }
      if (!clipped) context.restore();
    };
    const drawTrack = (events, type, ghost = false) => {
      const bounds = this.eventBounds(type); const seamlessGroups = new Set();
      const curveBatches = new Map();
      const display = eventDisplayIndex(this, events, this.chart); const { ranges } = display;
      const entries = display.index.query(this.beatAt(height, false), this.beatAt(HEADER_HEIGHT, false)).sort((a, b) => a.index - b.index);
      const groups = new Set(entries.map(entry => ranges.get(entry.index)));
      const selectedGroups = ghost ? new Set() : selectedEventGroups(this.selection, type, ranges);
      for (const group of groups) {
        if (timeline.seamlessEvents === false) continue;
        if (group.entries.length < 2 || selectedGroups.has(group) || display.unmergeable.has(group)) continue;
        this.drawEventChain(context, group, type, bounds, height, ghost);
        seamlessGroups.add(group);
      }
      context.save(); context.beginPath(); context.rect(layout.eventLeft, HEADER_HEIGHT, width - layout.eventLeft, height - HEADER_HEIGHT); context.clip();
      for (const { item, index } of entries) drawEntry(item, ghost ? -1 : index, type, bounds.x, bounds.width, ghost, seamlessGroups.has(ranges.get(index)), ranges.get(index), true, curveBatches);
      context.globalAlpha = ghost ? 0.4 : 1; context.strokeStyle = colors[NOISE_TRACKS.findIndex(track => track[0] === type)]; if (ghost) context.setLineDash([4, 3]);
      for (const [group, curves] of curveBatches) {
        const top = Math.max(HEADER_HEIGHT, this.y(beatValue(group.entries.at(-1).event.endTime)));
        const bottom = Math.min(height, this.y(beatValue(group.entries[0].event.startTime)));
        drawEventCurveBatch(context, curves, { x: bounds.x, y: top, width: bounds.width, height: Math.max(2, bottom - top) });
      }
      context.restore();
      if (type !== 'activeIntervals') this.drawEventValues(context, events, type, bounds, height, ghost, groups);
    };
    context.save(); context.beginPath(); context.rect(0, HEADER_HEIGHT, layout.split, height - HEADER_HEIGHT); context.clip();
    for (const { item: area, index } of this.visibleAreas(this.beatAt(height, false), this.beatAt(HEADER_HEIGHT, false))) drawEntry(area, index, null, this.areaX(area,index) - AREA_BAR_WIDTH / 2, AREA_BAR_WIDTH, false, false, null, true);
    context.restore();
    for (const [type] of NOISE_TRACKS) drawTrack(this.area()?.[type] ?? [], type);
    if (this.pending && this.cursor) {
      const start = this.pending; const current = this.cursor; const bounds = this.eventBounds(start.type); context.fillStyle = '#78d99b44'; const top = this.y(Math.max(start.beat, current.beat)); const bottom = this.y(Math.min(start.beat, current.beat)); context.fillRect(start.side === 'areas' ? this.areaX({ editorPositionX: this.editorX(start.x) }, 0) - AREA_BAR_WIDTH / 2 : bounds.x, top, start.side === 'areas' ? AREA_BAR_WIDTH : bounds.width, Math.max(4, bottom - top));
    }
    if (this.clipboard && this.cursor && !this.drag && !this.pending) {
      const delta = this.cursor.beat - this.clipboard.start;
      const ghosts = this.clipboard.entries.some(entry => entry.type === 'area') ? this.pastedAreas(this.cursor.beat).slice(this.areas().length) : [];
      for (const area of ghosts) drawEntry(area, -1, null, this.areaX(area, 0) - AREA_BAR_WIDTH / 2, AREA_BAR_WIDTH, true);
      const eventGhosts = new Map();
      for (const entry of this.clipboard.entries) if (entry.type !== 'area' && this.area()) {
        const value = { ...entry.value, startTime: fromNumber(beatValue(entry.value.startTime) + delta), endTime: fromNumber(beatValue(entry.value.endTime) + delta) };
        if (!eventGhosts.has(entry.type)) eventGhosts.set(entry.type, []); eventGhosts.get(entry.type).push(value);
      }
      for (const [type, events] of eventGhosts) drawTrack(events, type, true);
    }
    if (this.drag?.kind === 'rectangle') { const start = this.drag.start; const current = this.cursor; context.save(); context.lineWidth = 1; context.fillStyle = '#ffcc4430'; context.strokeStyle = '#ffdd77'; const top = this.y(start.rawBeat); const deltaY = this.y(current.rawBeat) - top; context.fillRect(start.x, top, current.x - start.x, deltaY); context.strokeRect(start.x, top, current.x - start.x, deltaY); context.restore(); }
    if (this.drag?.kind === 'stroke' && this.drag.moved) { context.save(); context.lineWidth = 1; context.strokeStyle = '#80ffff'; context.beginPath(); this.drag.points.forEach((point, index) => index ? context.lineTo(point.x, this.y(point.rawBeat)) : context.moveTo(point.x, this.y(point.rawBeat))); context.stroke(); context.restore(); }
    this.drawOwner(context, layout);
    const owner = this.area() ? `#${this.selected} ${this.area().Name || '未命名噪域'}` : t('noise-area.sd7b34fd');
    const description = t('noise-area.se2f1ca6', { p0: this.areas().length, p1: owner });
    if (description !== this.ariaDescription) { this.canvas.setAttribute('aria-description', description); this.ariaDescription = description; }
    drawEditorJudgement(context, [{ left: 0, right: width, y: this.y(timeline.origin) }], timeline.judgementColor ?? '#ffffff', editorJudgementWidth(timeline, timeline.gridReferenceWidth ?? width), timeline.judgementAlpha);
  }
