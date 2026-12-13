import { deleteLine, duplicateLine, ensureLineCount, reorderLine } from '@rpen/application/line-commands.mjs';
import { libraryImages } from '@rpen/core/asset-library.mjs';
import { groupNames, lineGroupIndex, reservedLineGroupName } from '@rpen/core/line-groups.mjs';
import { assetReference } from '@rpen/platform/asset-library.mjs';
import { assetPath } from '@rpen/platform/files.mjs';

const fields = new Map(Object.entries({ name: 'Name', g: 'Group', parent: 'father', z: 'zOrder',
  texture: 'Texture', cover: 'isCover', bpm: 'bpmfactor', ax: 'anchor', ay: 'anchor',
  rotate: 'rotateWithFather', attach: 'attachUI' }));
const relativeFields = new Set(['z', 'bpm', 'ax', 'ay']);
const validIndex = (index, list) => Number.isInteger(index) && index >= 0 && index < list.length;
const parentOf = line => line.father ?? -1;
const bpmOf = line => 1 / (line.bpmfactor ?? 1);
const anchorOf = (line, axis) => line.anchor?.[axis] ?? 0.5;

function invalid(key) { return new Error(`判定线字段「${key}」的值无效`); }
function text(value, key) {
  if (typeof value !== 'string') throw invalid(key);
  return value.trim();
}
function number(value, key) {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  if (!Number.isFinite(value)) throw invalid(key);
  return value;
}
function flag(value, key) {
  if (value === true || value === false) return Number(value);
  value = number(value, key);
  if (value !== 0 && value !== 1) throw invalid(key);
  return value === 0 ? 0 : 1;
}

// Only inspect the affected parent chains, so unrelated edits can leave old data
// alone. Validate the final graph, not transient states within a batch.
function validateParents(lines, starts) {
  const complete = new Set();
  for (const start of starts) {
    const path = new Set();
    let index = start;
    while (index !== -1 && !complete.has(index)) {
      if (!validIndex(index, lines) || !lines[index]) throw new Error('父线不存在');
      if (path.has(index)) throw new Error('父线关系不能形成循环');
      path.add(index);
      index = parentOf(lines[index]);
    }
    for (const index of path) complete.add(index);
  }
}

export function createLineWorkbenchDraft(chart, { assets = new Map(), chartName = '', lineDefaults } = {}) {
  const original = chart;
  const lines = () => chart.judgeLineList ?? [];
  const requireLine = index => {
    if (!validIndex(index, lines()) || !lines()[index]) throw new Error('判定线不存在');
  };
  const normalizeTexture = value => {
    const name = text(value, 'texture');
    if (!name) return 'line.png';
    // An exact asset key is a library selection, not a chart-relative lookup.
    const path = assets.has(name) ? name : assetPath(assets, name, chartName);
    return path ? assetReference(assets, path, chartName) : name;
  };

  function patchLine(line, changes, groups, lineCount) {
    const next = { ...line };
    let anchors;
    const touched = new Set();
    for (const { key, value, relative } of changes) {
      const field = fields.get(key);
      touched.add(field);
      switch (key) {
        case 'name': next.Name = text(value, key); break;
        case 'g': {
          const group = number(value, key);
          if (!validIndex(group, groups)) throw invalid(key);
          next.Group = group;
          break;
        }
        case 'parent': {
          const parent = number(value, key);
          if (!Number.isInteger(parent) || parent < -1 || parent >= lineCount) throw invalid(key);
          next.father = parent;
          break;
        }
        case 'z': next.zOrder = Math.trunc(number(number(value, key) + (relative ? number(next.zOrder ?? 0, key) : 0), key)); break;
        case 'texture': next.Texture = normalizeTexture(value); break;
        case 'cover': next.isCover = flag(value, key); break;
        case 'bpm': {
          const multiplier = number(value, key) + (relative ? bpmOf(next) : 0);
          const factor = 1 / multiplier;
          if (!Number.isFinite(multiplier) || !Number.isFinite(factor) || factor <= 0) throw invalid(key);
          // Avoid rounding drift when the editor submits the displayed number back.
          if (multiplier !== bpmOf(next) || !Number.isFinite(next.bpmfactor)) next.bpmfactor = factor;
          break;
        }
        case 'ax':
        case 'ay': {
          const axis = key === 'ax' ? 0 : 1;
          anchors ??= Array.isArray(line.anchor) ? [...line.anchor] : [anchorOf(line, 0), anchorOf(line, 1)];
          anchors[axis] = number(number(value, key) + (relative ? number(anchors[axis] ?? 0.5, key) : 0), key);
          break;
        }
        case 'rotate': next.rotateWithFather = flag(value, key); break;
        case 'attach': next.attachUI = text(value, key) || undefined; break;
      }
    }
    if (anchors && (anchors.length !== line.anchor?.length || anchors.some((value, i) => !Object.is(value, line.anchor?.[i])))) next.anchor = anchors;
    return [...touched].some(key => !Object.is(line[key], next[key])) ? next : line;
  }

  return {
    get chart() { return chart; },
    get rows() {
      return lines().map((line, id) => ({ id, name: line.Name ?? '', g: lineGroupIndex(line),
        parent: parentOf(line), z: line.zOrder ?? 0, texture: line.Texture ?? 'line.png',
        cover: Number(line.isCover ?? 1) === 1 ? 1 : 0, bpm: bpmOf(line),
        ax: anchorOf(line, 0), ay: anchorOf(line, 1),
        rotate: (line.rotateWithFather ?? ((chart.META?.RPEVersion ?? 0) >= 163)) ? 1 : 0,
        attach: line.attachUI ?? '' }));
    },
    get groups() { return groupNames(chart); },
    get textures() { return [...new Set(['line.png', ...libraryImages(assets, chart, chartName).map(([name]) => name)])]; },
    get dirty() { return chart !== original; },
    update(ids, changes) {
      if (!Array.isArray(changes) || !ids?.[Symbol.iterator] || typeof ids === 'string') throw new Error('无效的批量编辑');
      for (const change of changes) {
        if (!change || !fields.has(change.key) ||
            (change.relative !== undefined && typeof change.relative !== 'boolean') ||
            (change.relative && !relativeFields.has(change.key))) throw new Error('无效的判定线编辑字段');
      }
      const targets = new Set(ids);
      for (const index of targets) requireLine(index);
      if (!targets.size || !changes.length) return;
      const before = lines(), next = [...before], groups = groupNames(chart);
      const parentEdit = changes.some(change => change.key === 'parent');
      let changed = false;
      for (const index of targets) {
        next[index] = patchLine(before[index], changes, groups, before.length);
        changed ||= next[index] !== before[index];
      }
      if (parentEdit) validateParents(next, targets);
      if (changed) chart = { ...chart, judgeLineList: next };
    },
    add(count = 1) {
      if (!Number.isSafeInteger(count) || count < 1) throw new Error('新增判定线数量必须为正整数');
      const index = lines().length;
      chart = ensureLineCount(chart, index + count, lineDefaults);
      return index;
    },
    copy(index) {
      requireLine(index);
      const destination = lines().length;
      const next = duplicateLine(chart, index);
      validateParents(next.judgeLineList, [destination]);
      chart = next;
      return destination;
    },
    remove(index) {
      requireLine(index);
      if (lines().length <= 1) throw new Error('至少保留一条判定线');
      chart = deleteLine(chart, index);
    },
    move(from, to) {
      requireLine(from); requireLine(to);
      if (from !== to) chart = reorderLine(chart, from, to);
    },
    changeGroup(action, index, name) {
      const groups = groupNames(chart);
      // Keep raw names for existing slots, including legacy whitespace or blanks.
      const raw = Array.isArray(chart.judgeLineGroup) && chart.judgeLineGroup.length ? [...chart.judgeLineGroup] : groups;
      if (action === 'add' || action === 'rename') {
        name = text(name, 'g');
        if (!name || reservedLineGroupName(name)) throw new Error('分组名称不能为空或使用保留名称');
        if (action === 'add') {
          chart = { ...chart, judgeLineGroup: [...raw, name] };
          return groups.length;
        }
        if (!validIndex(index, groups)) throw new Error('判定线分组不存在');
        if (raw[index] !== name) {
          raw[index] = name;
          chart = { ...chart, judgeLineGroup: raw };
        }
      } else if (action === 'delete') {
        if (!validIndex(index, groups) || index === 0) throw new Error('不能删除该判定线分组');
        raw.splice(index, 1);
        const next = lines().map(line => {
          const group = lineGroupIndex(line);
          const destination = group === index ? 0 : group > index ? group - 1 : group;
          return destination === group ? line : { ...line, Group: destination };
        });
        chart = { ...chart, judgeLineGroup: raw, judgeLineList: next };
      } else throw new Error('无效的判定线分组操作');
    },
  };
}
