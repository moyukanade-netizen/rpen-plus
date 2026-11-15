import { activate as activateSplit } from './tools/one-click-split/main.mjs';
import { activate as activateBpm } from './tools/music-chart/main.mjs';
import { activate as activateIntersection } from './tools/measure-intersection/main.mjs';
import { activate as activateHoldDecoration } from './tools/hold-endpoint-decoration/main.mjs';
import { createChildScope } from './tools/child-scope.mjs';
export const LEGACY_SETTINGS = {
  split:{'open-key':{key:'splitShortcut',default:'CTRL&ALT&S'},'lead-beats':{key:'splitLeadBeats',default:4},'fit-precision':{key:'splitFitPrecision',default:0.01},'fit-density':{key:'splitFitDensity',default:256},'fit-subdivisions':{key:'splitFitSubdivisions',default:2}},
  bpm: {
    'measure-key':{key:'bpmShortcut',default:'CTRL&SHIFT&B'},
    'bpm-min': { key: 'bpmMin', default: 60 },
    'bpm-max': { key: 'bpmMax', default: 400 },
    'round-bpm': { key: 'bpmRound', default: true },
    'max-seconds': { key: 'bpmMaxSeconds', default: 90 },
  },
  intersection: { decimals: { key: 'intersectionDecimals', default: 3 } },
  'hold-decoration': {
    'tail-key': { key: 'holdTailKey', default: 'CTRL&R' },
    'head-key': { key: 'holdHeadKey', default: 'SHIFT&R' },
    'rr-tail-offset': { key: 'holdRrTailOffset', default: 64 },
  },
};
function install(api, settings, id, activate) {
  const scope = createChildScope(api, settings, id, LEGACY_SETTINGS[id]);
  try {
    const cleanup = activate(scope.api);
    if (cleanup?.then) throw Error('Legacy installer must activate synchronously: ' + id);
    scope.add(cleanup);
    return scope.dispose;
  } catch (error) { scope.dispose(); throw error; }
}
export const installSplit = (api, settings) => install(api, settings, 'split', activateSplit);
export const installBpm = (api, settings) => install(api, settings, 'bpm', activateBpm);
export const installIntersection = (api, settings) => install(api, settings, 'intersection', activateIntersection);
export const installHoldDecoration = (api, settings) => install(api, settings, 'hold-decoration', activateHoldDecoration);
