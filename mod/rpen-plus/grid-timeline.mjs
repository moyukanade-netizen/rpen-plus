// Source repository https://github.com/kclg-YSJ/rpe-next (PolyForm-Noncommercial-1.0.0)
import{prepareCanvas,NOTE_COLORS}from'@rpen/ui/timeline.mjs';
import{beatValue,snapTime}from'./grid-host-deps.mjs';
import{noteIsAbove}from'@rpen/core/chart.mjs';
import{simultaneousNotes}from'@rpen/core/editor-display.mjs';
import{verticalGrid}from'@rpen/core/edit-grid.mjs';
import{drawClipboard}from'@rpen/ui/clipboard-preview.mjs';
import{visibleGridLanes}from'./grid-lanes.mjs';
export function drawDenseTimeline(playBeat) {
    if (this.refreshMultiLineExpression()) this.onMultiLineChange?.();
    const session = this.getSession();
    this.syncMultiLineChrome('notes', this.notesCanvas.clientWidth);
    const { context, width, height } = prepareCanvas(this.notesCanvas, this.noteView ? { width: this.notesCanvas.clientWidth, height: this.notesCanvas.clientHeight } : undefined);
    if (this.noteView?.flow) {
      context.save(); context.globalAlpha = this.noteView.panelOpacity; context.fillStyle = '#20262e'; context.fillRect(0, 0, width, height);
    }
    const multiNotes = session.multiLineActive && session.multiLineMode === 'notes';
    const noteLayout = this.multiLineLayout(width, 'notes');
    if (session.multiLineActive && noteLayout.count > 1) {
      const { panelWidth, gap, stride, offset, first, last } = this.multiLineLayout(width, 'notes', noteLayout.gap);
      context.fillStyle = '#242424';
      for (let panel = first; panel < Math.min(last, noteLayout.count - 1); panel++) context.fillRect(panel * stride + panelWidth - offset, 0, gap, height);
    }
    if (multiNotes && this.panelCount('notes') !== 1) this.drawMultiLineGrid(context, width, height, playBeat, 'notes'); else this.grid(context, width, height, playBeat);
    context.strokeStyle = '#555555';
    const grid = verticalGrid(this.gridCount);
    const extent = 675;
    const cameraX = this.cameraX ?? 0;
    const halfRange = this.panelWidth(width, 'notes') / 2 / this.horizontalScale();
    const startX = this.noteView ? -this.noteView.originX / this.noteView.pixelsPerUnit : cameraX - halfRange;
    const endX = this.noteView ? (width - this.noteView.originX) / this.noteView.pixelsPerUnit : cameraX + halfRange;
    const {lanes}=visibleGridLanes(this.gridCount,startX,endX,this.noteView?.pixelsPerUnit??this.horizontalScale());
    const horizontalScale = this.horizontalScale();
    for (let panel = noteLayout.first; panel < noteLayout.last; panel++) {
      const lineIndex = noteLayout.indices[panel];
      for (const lane of lanes) {
        const center = Math.abs(lane) < 1e-7;
        const boundary = Math.abs(Math.abs(lane) - extent) < 1e-7;
        context.strokeStyle = center ? '#9ba5b0' : boundary ? '#737d88' : '#555555'; context.lineWidth = center ? 2 : boundary ? 1.5 : 1;
        const x = this.noteView ? this.noteHorizontal(lane, lineIndex) : panel * noteLayout.stride - noteLayout.offset + (noteLayout.panelWidth / 2 + (lane - cameraX) * horizontalScale);
        context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke();
      }
    }
    if (noteLayout.count > 1) {
      const { panelWidth, stride, offset, first, last } = noteLayout;
      context.strokeStyle = '#333b45'; context.lineWidth = 2;
      for (let panel = first; panel < Math.min(last, noteLayout.count - 1); panel++) { const separator = panel * stride + panelWidth - offset; context.beginPath(); context.moveTo(separator, 0); context.lineTo(separator, height); context.stroke(); }
    }
    context.lineWidth = 1;
    if (this.noteView?.flow) context.restore();
    this.drawJudgement(context, width, height, playBeat, 'notes');
    if (this.highlightChart !== session.chart || this.highlightTempo !== this.tempo) {
      this.highlightChart = session.chart; this.highlightTempo = this.tempo; this.simultaneous = simultaneousNotes(session.chart, this.tempo);
      if (session.largeDocument) for (const line of session.chart.judgeLineList) for (const note of line.notes) if (note._rpenLargeRef?.multi) this.simultaneous.add(note);
    }
    if (this.getSession().multiLineActive && this.getSession().multiLineMode === 'notes') this.drawMultiLineNotes(context, width, height);
    this.drawCurveGhost(context);
    drawClipboard(this, context, width, height, 'notes');
    const entries = new Map(multiNotes ? [] : this.visible().map(entry => [entry.index, entry]));
    if (session.multiLineActive && !session.multiLineIndices.length) entries.clear();
    if (!multiNotes && ['move', 'startTime', 'endTime'].includes(this.drag?.kind)) for (const index of session.selection) entries.set(index, { item: session.notes[index], index });
    const orderedEntries = multiNotes ? [] : [...entries.values()].sort((left, right) => Number(right.item.type === 2) - Number(left.item.type === 2));
    const direct = Boolean(this.noteView?.flow), draft = direct ? this.previewNotes()?.get(session.lineIndex) : null;
    if (direct) {
      for (const entry of orderedEntries) entry.note = draft?.get(entry.index) ?? entry.item;
      this.noteView.connections?.(context, orderedEntries);
    }
    for (const side of direct ? [1, -1] : [0]) {
      if (direct) { context.save(); this.clipNoteSide(context, side, width, height); }
      for (const entry of orderedEntries) {
        const selected = session.selection.has(entry.index);
        const note = direct ? entry.note : selected ? this.movedNote(entry.item) : entry.item;
        if (direct && side !== (noteIsAbove(note) ? 1 : -1)) continue;
        const horizontal = this.noteHorizontal(note.positionX);
        const vertical = this.noteVertical(note);
        const endVertical = this.noteVertical(note, 'endTime');
        const highlight = this.highlight !== false && this.simultaneous.has(entry.item);
        const noteWidth = this.noteWidth(note, highlight), baseWidth = this.noteBaseWidth(note);
        const renderedHorizontal = this.clampNoteHorizontal(horizontal, noteWidth, width);
        if (renderedHorizontal == null) continue;
        context.globalAlpha = note.isFake ? 0.45 : noteIsAbove(note) ? 1 : 0.7;
        context.fillStyle = NOTE_COLORS[note.type];
        const textured = note.type === 2 ? this.skin?.hold(context, renderedHorizontal, vertical, endVertical, baseWidth, highlight, true, note.tint ?? note.color, 68 * this.renderNoteScale, direct ? side : 1) : this.skin?.head(context, note.type, renderedHorizontal, vertical, baseWidth, highlight, note.tint ?? note.color, 5 * this.renderNoteScale, 68 * this.renderNoteScale);
        if (!textured && note.type === 2) {
          context.globalAlpha *= 0.45;
          const top = Math.max(-10, Math.min(vertical, endVertical)), bottom = Math.min(height + 10, Math.max(vertical, endVertical));
          context.fillRect(renderedHorizontal - noteWidth / 2, top, noteWidth, Math.max(0, bottom - top));
          context.globalAlpha = 1;
          context.fillRect(renderedHorizontal - noteWidth / 2, endVertical - 3 * this.renderNoteScale, noteWidth, 6 * this.renderNoteScale);
        }
        if (!textured) context.fillRect(renderedHorizontal - noteWidth / 2, vertical - 4 * this.renderNoteScale, noteWidth, 8 * this.renderNoteScale);
        if (selected) { context.strokeStyle = '#fff'; context.lineWidth = 2; context.strokeRect(renderedHorizontal - noteWidth / 2 - 3, vertical - 4 * this.renderNoteScale - 3, noteWidth + 6, 8 * this.renderNoteScale + 6); context.lineWidth = 1; }
        context.globalAlpha = 1;
      }
      if (direct) context.restore();
    }
    if (this.drag?.kind === 'rectangle' && !this.marqueeOverlay) {
      context.fillStyle = '#81bfff22'; context.strokeStyle = '#81bfff';
      const start = this.rectangleStart(this.drag); const { current } = this.drag;
      context.fillRect(start.x, start.y, current.x - start.x, current.y - start.y);
      context.strokeRect(start.x, start.y, current.x - start.x, current.y - start.y);
    }
    if (this.pendingHold && this.cursor) {
      const lineIndex = this.pendingHold.lineIndex ?? this.getSession().lineIndex;
      const side = this.pendingHold.side ?? 1;
      const tailBeat = direct ? beatValue(snapTime(this.timeAt(this.cursor.y, side), this.division, this.tempo, this.factor)) : this.snappedBeat(this.cursor.y);
      const head = this.verticalForLine(this.pendingHold.beat, lineIndex, height, side); const tail = this.verticalForLine(tailBeat, lineIndex, height, side);
      if (direct) { context.save(); this.clipNoteSide(context, side, width, height); }
      const pendingHorizontal = this.noteHorizontal(this.pendingHold.positionX, lineIndex);
      const noteWidth = this.noteBaseWidth({ size: this.getSession().noteDefaults.size });
      context.globalAlpha = 0.65;
      if (!this.skin?.hold(context, pendingHorizontal, head, tail, noteWidth, false, true, undefined, noteWidth, direct ? side : 1)) context.fillRect(pendingHorizontal - noteWidth / 2, Math.min(head, tail), noteWidth, Math.abs(tail - head));
      context.globalAlpha = 1;
      if (direct) context.restore();
    } else if (this.cursor && this.tool && (!multiNotes || session.multiLineIndices.length)) {
      const lineIndex = this.cursorLineIndex ?? this.lineIndexAt(this.cursor.x, width, 'notes');
      const positionX = this.notePositionAt(this.cursor.x, lineIndex);
      context.fillStyle = NOTE_COLORS[this.tool] + '88';
      const side = direct ? this.noteView.sideAt(this.cursor.y) : 1, vertical = this.verticalForLine(this.snappedBeat(this.cursor.y), lineIndex, height, side);
      if (direct) { context.save(); this.clipNoteSide(context, side, width, height); }
      const noteWidth = this.noteBaseWidth({ size: this.getSession().noteDefaults.size });
      context.fillRect(this.noteHorizontal(positionX, lineIndex) - noteWidth / 2, vertical - 3 * this.renderNoteScale, noteWidth, 6 * this.renderNoteScale);
      if (direct) context.restore();
    }
    context.globalAlpha = 1;
    if (this.drag?.kind === 'stroke') {
      context.strokeStyle = this.drag.remove ? '#ff8080' : '#80ffff'; context.beginPath();
      this.drag.points.forEach((point, index) => index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y)); context.stroke();
    }
    if (Number.isFinite(this.scaleAxis)) {
      context.save(); context.strokeStyle = '#fff3a3'; context.lineWidth = 2; context.setLineDash([8, 5]);
      const lines = session.multiLineActive && session.multiLineMode === 'notes'
        ? session.targetLineIndices
        : [this.scaleAxisLine ?? session.lineIndex];
      for (const lineIndex of lines) {
        const horizontal = this.noteHorizontal(this.scaleAxis, lineIndex);
        context.beginPath(); context.moveTo(horizontal, 0); context.lineTo(horizontal, height); context.stroke();
      }
      context.restore();
    }
    if (multiNotes) this.drawMultiLineBeatLabels(context, width, height, 'notes');
    if (!this.notesOnly && !this.noteView && !(session.multiLineActive && session.multiLineMode === 'notes')) {
      this.drawEvents(playBeat);
    }
  }
