import { beatValue } from '@rpen/core/beat.mjs';
import { snapTime } from '@rpen/core/edit-grid.mjs';
import { createNote } from '@rpen/core/chart.mjs';
import { createChartExport, download } from '@rpen/platform/files.mjs';
import {
  KIND_HEAD, KIND_TAIL,
  endpointType, isEndpointNote, projectNote, projectChart, transformSessionCharts,
} from './model.mjs';
const messages = {
  'zh-CN': {
    noChart: '请先打开一份谱面。',
    noCursor: '请先把鼠标移到音符编辑区，再按快捷键。',
    needNoteArea: '请把鼠标放在音符编辑区（或打开直接放置面板）后再放置。',
    placedHead: (line, beat) => `已放置 Hold 头装饰：第 ${line} 线 / ${formatBeat(beat)} 拍`,
    placedTail: (line, beat) => `已放置 Hold 尾装饰：第 ${line} 线 / ${formatBeat(beat)} 拍`,
    failed: error => `放置失败：${error?.message ?? error}`,
    exportedRR: name => `已导出 RR 可读 PEZ：${name}`,
    exportedSelf: name => `已导出谱面 PEZ（保留端点元数据）：${name}`,
    exportFailed: error => `导出失败：${error?.message ?? error}`,
  },
  'en-US': {
    noChart: 'Open a chart first.',
    noCursor: 'Move the pointer over the note editor first.',
    needNoteArea: 'Put the pointer over the note editor (or open direct placement) before placing.',
    placedHead: (line, beat) => `Placed Hold head decoration: line ${line} / beat ${formatBeat(beat)}`,
    placedTail: (line, beat) => `Placed Hold tail decoration: line ${line} / beat ${formatBeat(beat)}`,
    failed: error => `Could not place decoration: ${error?.message ?? error}`,
    exportedRR: name => `Exported RR-readable PEZ: ${name}`,
    exportedSelf: name => `Exported chart PEZ (endpoint metadata preserved): ${name}`,
    exportFailed: error => `Export failed: ${error?.message ?? error}`,
  },
};
function language() {
  return String(navigator.language || 'zh-CN').toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US';
}
function formatBeat(value) {
  return Number(value).toFixed(3).replace(/\.?0+$/, '') || '0';
}
function sanitizeFilename(value) {
  return String(value || 'chart').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 120) || 'chart';
}
export function activate(api) {
  const editor = api.editor;
  const text = () => messages[language()];
  const standardChart = chart => projectChart(chart, api.settings.get('rr-tail-offset'));
  api.dispose(() => {
    transformSessionCharts(editor.session, standardChart);
    editor.invalidate?.();
  });
  if (editor.diagnostics) {
    try {
      const prototype = Object.getPrototypeOf(editor.diagnostics);
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'issues');
      if (descriptor?.get) {
        Object.defineProperty(prototype, 'issues', {
          configurable: true,
          enumerable: descriptor.enumerable,
          get() {
            const issues = descriptor.get.call(this);
            if (!issues.length) return issues;
            return issues.filter(issue => !isEndpointIssue(this.context?.chart, issue));
          },
        });
        api.dispose(() => Object.defineProperty(prototype, 'issues', descriptor));
      }
    } catch (error) {
      api.log('diagnostics integration skipped', error);
    }
  }
  api.hook('chart:serialize', output => {
    output.chart = projectChart(output.chart, api.settings.get('rr-tail-offset'));
  });
  api.hook('chart:parsed', output => {
    output.chart = standardChart(output.chart);
  });
  transformSessionCharts(editor.session, standardChart);
  function noteAreaActive() {
    const timeline = editor.timeline;
    const session = editor.session;
    if (!timeline || !session) return false;
    if (editor.directPlacement?.active) return true;
    if (editor.preview?.visible) return false;
    return timeline.hoverArea === 'notes' || (!timeline.hoverArea && session.focus === 'notes');
  }
  function cursorPlacement() {
    const timeline = editor.timeline;
    const session = editor.session;
    const cursor = timeline?.cursor ?? timeline?.clipboardPointer;
    if (!cursor) return null;
    const lineIndex = timeline.cursorLineIndex ?? session.lineIndex;
    if (!editor.chart?.judgeLineList?.[lineIndex]) return null;
    const positionX = timeline.notePositionAt(cursor.x, lineIndex);
    if (!Number.isFinite(positionX)) return null;
    const factor = timeline.factorForLine(lineIndex);
    const side = timeline.noteView?.flow ? timeline.noteView.sideAt(cursor.y) : 1;
    const beat = timeline.noteView?.flow
      ? beatValue(snapTime(timeline.timeAt(cursor.y, side), timeline.division, editor.tempo, factor))
      : timeline.snappedBeat(cursor.y);
    if (!Number.isFinite(beat)) return null;
    return { lineIndex, positionX, beat, side };
  }
  function place(kind) {
    if (!editor.hasDocument) {
      api.notify(text().noChart, 'warning');
      return false;
    }
    if (!noteAreaActive()) {
      api.notify(text().needNoteArea, 'warning');
      return false;
    }
    const placement = cursorPlacement();
    if (!placement) {
      api.notify(text().noCursor, 'warning');
      return false;
    }
    const { lineIndex, positionX, beat, side } = placement;
    const type = endpointType(kind);
    try {
      const session = editor.session;
      const note = projectNote({ ...createNote(type, beat, positionX), isFake: 1 }, api.settings.get('rr-tail-offset'));
      if (editor.timeline.noteView?.flow) note.above = side > 0 ? 1 : 2;
      const label = kind === KIND_TAIL ? '放置 Hold 尾装饰' : '放置 Hold 头装饰';
      let inserted = false;
      if (typeof session.insertNotesAt === 'function') inserted = session.insertNotesAt(lineIndex, [note], label);
      else {
        const chart = editor.chart;
        const line = chart?.judgeLineList?.[lineIndex];
        if (line) {
          const notes = [...(line.notes ?? []), note].sort((left, right) => beatValue(left.startTime) - beatValue(right.startTime));
          const next = { ...chart, judgeLineList: chart.judgeLineList.map((entry, index) => index === lineIndex ? { ...entry, notes, numOfNotes: notes.length } : entry) };
          if (typeof editor.commit === 'function') { editor.commit(label, next); inserted = true; }
          else if (typeof session.commit === 'function') { session.commit(label, next); inserted = true; }
        }
      }
      if (!inserted) throw new Error("目标判定线不可用");
      editor.invalidate?.();
      return true;
    } catch (error) {
      api.log(error);
      api.notify(text().failed(error), 'error');
      return false;
    }
  }
  api.commands.register({
    id: 'place-hold-tail',
    title: '放置 Hold 尾装饰',
    setting: 'tail-key',
    run: () => place(KIND_TAIL),
  });
  api.commands.register({
    id: 'place-hold-head',
    title: '放置 Hold 头装饰',
    setting: 'head-key',
    run: () => place(KIND_HEAD),
  });
  function baseName() {
    return sanitizeFilename(String(editor.chartName || editor.chart?.META?.name || 'chart').replace(/\.(?:json|pez)$/i, ''));
  }
  api.commands.register({
    id: 'export-rr-pez',
    title: '导出 RR 可读谱面 (PEZ)',
    run: () => {
      if (!editor.hasDocument) {
        api.notify(text().noChart, 'warning');
        return;
      }
      try {
        const projected = projectChart(editor.chart, api.settings.get('rr-tail-offset'));
        const result = createChartExport(projected, editor.assets ?? new Map(), editor.chartName, {
          compatibility: 'next',
          format: 'pez',
          compact: true,
          name: baseName() + '.rr',
        });
        const name = download(result.blob, result.name);
        api.notify(text().exportedRR(name), 'success');
      } catch (error) {
        api.log(error);
        api.notify(text().exportFailed(error), 'error');
      }
    },
  });
  api.commands.register({
    id: 'export-self-pez',
    title: '导出谱面 (PEZ，保留端点元数据)',
    run: () => {
      if (!editor.hasDocument) {
        api.notify(text().noChart, 'warning');
        return;
      }
      try {
        const result = createChartExport(projectChart(editor.chart, api.settings.get('rr-tail-offset')), editor.assets ?? new Map(), editor.chartName, {
          compatibility: 'next',
          format: 'pez',
          compact: true,
          name: baseName(),
        });
        const name = download(result.blob, result.name);
        api.notify(text().exportedSelf(name), 'success');
      } catch (error) {
        api.log(error);
        api.notify(text().exportFailed(error), 'error');
      }
    },
  });
  api.log('ready: standard fake Hold endpoints with metadata; local shortcuts; both exports are PEZ');
  return () => {};                                                  
}
function isEndpointIssue(chart, issue) {
  if (!issue || !['value', 'holdZero', 'noteTime'].includes(issue.code)) return false;
  const note = chart?.judgeLineList?.[issue.line]?.notes?.[issue.index];
  return isEndpointNote(note);
}
