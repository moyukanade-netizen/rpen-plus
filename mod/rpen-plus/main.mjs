/* 致谢：天远ty提供了大量测试、建议与创意。
参考：https://github.com/pashippercode/rpe-next/commit/43b558704166ad61f09c6af41062c5017b4b8d42
第三方适配代码许可：https://polyformproject.org/licenses/noncommercial/1.0.0 */
import{installToHold,installDechord,installParents,installMergeShortcut}from'./editor-actions.mjs';
import{installClipboard}from'./clipboard.mjs';
import{installVisibility,installFreecam,installPreviewZoom,installEscPreview,installLineShortcut}from'./preview-controls.mjs';
import{installImmersive}from'./immersive.mjs';
import{installSelectionGreen}from'./selection-display.mjs';
import{installGridLines,installTimeZoom}from'./ranges.mjs';
import{installEasingDrag}from'./easing-drag.mjs';
import{installCustomCurve}from'./custom-curve.mjs';
import{installSplit,installBpm,installIntersection,installHoldDecoration}from'./legacy-tools.mjs';
import{installAbButtons}from'./ab-buttons.mjs';
import{installPerformance}from'./performance.mjs';
import{installOverlapFan}from'./overlap-display.mjs';
import{installNoteToggles}from'./note-toggles.mjs';
import{installNumericSelectors}from'./numeric-selectors.mjs';
import{installEasingRow}from'./easing-selector.mjs';
import{installDirectSampling}from'./direct-sampling.mjs';
import{installToolShortcuts}from'./tool-shortcuts.mjs';
import{installBatchShortcuts}from'./batch-shortcuts.mjs';
import{installCtrlCurve,installCtrlPlacementKeys}from'./ctrl-curve.mjs';
import{installToolbarSwap}from'./placement-tools.mjs';
import{installNewChart}from'./new-chart.mjs';
import{installRpeCompatibility}from'./rpe-compat.mjs';
import{installModManagerUi}from'./mod-manager-ui.mjs';
import{installButtonCompatibility}from'./button-compat.mjs';
import{installSelectionOutline}from'./selection-outline.mjs';
import{installManagerEntries}from'./manager-entries.mjs';
import{installPeakSuppression}from'./peak-suppression.mjs';
import{installOverallShift}from'./overall-shift.mjs';
import{installQuickCurveCompatibility}from'./quick-curve-compat.mjs';
import{installExactGridPlacement}from'./exact-grid-placement.mjs';
import{installEventToolShortcuts}from'./event-tool-shortcuts.mjs';
import{installButtonShortcuts}from'./button-shortcuts.mjs';
import{installLobby}from'./lobby-client.mjs';
import{installLatchedCurve}from'./latched-curve.mjs';
import{installNavigationTransition}from'./navigation-transition.mjs';
import{installSmoothTransitions}from'./smooth-transitions.mjs';
import{installAudioBeatTool}from'./audio-beat-tool.mjs';
import{createSettings}from'./settings.mjs';import{installPanel}from'./panel.mjs';
export function activate(api){
 const buttonStyle=installButtonCompatibility(api),settings=createSettings(api),modules=new Map([['audio-beat-tool',installAudioBeatTool],['lobby',installLobby],['event-tool-shortcuts',installEventToolShortcuts],['button-shortcuts',installButtonShortcuts],['overall-shift',installOverallShift],['peak-suppression',installPeakSuppression],['ctrl-curve',(api,settings)=>settings.value('quickCurveMode')==='latched'?installLatchedCurve(api,settings):installCtrlCurve(api)],['batch-shortcuts',installBatchShortcuts],['toolbar-swap',installToolbarSwap],['mod-manager-ui',installModManagerUi],['grid-lines',installGridLines],['rpe-compat',installRpeCompatibility],['new-chart',installNewChart],['tohold',installToHold],['dechord',installDechord],['parents',installParents],['merge-shortcut',installMergeShortcut],['clipboard',installClipboard],['visibility',installVisibility],['freecam',installFreecam],['preview-zoom',installPreviewZoom],['esc-preview',installEscPreview],['line-shortcut',installLineShortcut],['selection-green',installSelectionGreen],['time-zoom',installTimeZoom],['easing-drag',installEasingDrag],['custom-easing',installCustomCurve],['split',installSplit],['bpm',installBpm],['intersection',installIntersection],['hold-decoration',installHoldDecoration],['ab-buttons',installAbButtons],['performance',installPerformance],['overlap-fan',installOverlapFan],['note-toggles',installNoteToggles],['direct-sampling',installDirectSampling],['numeric-selectors',(api,settings)=>{const easing=globalThis.rpenMods?.runtime.loaded.has('rpe-feel')?()=>{}:installEasingRow();try{const numeric=installNumericSelectors(api,settings);return()=>{numeric();easing();};}catch(error){easing();throw error;}}]]),active=new Map(),errors=new Map();
 const inherited=new Map(),legacyFor=id=>({split:'one-click-split',bpm:'music-chart',intersection:'measure-intersection','hold-decoration':'hold-endpoint-decoration','ab-buttons':'rpe-feel'}[id]);
 const status=id=>id==='smooth-transitions'?(settings.get(id)?'已启用':'已关闭'):inherited.has(id)?'由旧模组提供':id==='line-shortcut-edit'?(settings.get(id)?settings.get('line-shortcut')?'已启用（依赖选线功能）':"需先开启“Ctrl＋数字选线”":'已关闭'):errors.has(id)?'加载失败：'+errors.get(id):!modules.has(id)?'尚未接入':active.has(id)?'已启用':'已关闭';
 const reconcile=id=>{if(!modules.has(id))return;try{if(!settings.get(id)){active.get(id)?.();active.delete(id);inherited.delete(id);}else if(legacyFor(id)&&globalThis.rpenMods?.runtime.loaded.has(legacyFor(id))){active.get(id)?.();active.delete(id);inherited.set(id,legacyFor(id));errors.delete(id);return;}else if(!active.has(id)){const duplicate=legacyFor(id);if(duplicate&&globalThis.rpenMods?.runtime.loaded.has(duplicate)){inherited.set(id,duplicate);errors.delete(id);return;}inherited.delete(id);const dispose=modules.get(id)(api,settings);active.set(id,typeof dispose==='function'?dispose:()=>{});}errors.delete(id);}catch(e){errors.set(id,e.message);api.notify('RPEN++ '+id+'：'+e.message,'error');}};
 for(const id of modules.keys())reconcile(id);
 let outline=installSelectionOutline(api,settings);
  const off=settings.onChange(id=>{if(id==='quickCurveMode'){active.get('ctrl-curve')?.();active.delete('ctrl-curve');reconcile('ctrl-curve');}else if(id==='lobbyServer'){active.get('lobby')?.();active.delete('lobby');reconcile('lobby');}else if(id==='grid-lines'){outline();for(const key of ['overlap-fan','selection-green']){active.get(key)?.();active.delete(key);}reconcile(id);for(const key of ['selection-green','overlap-fan'])reconcile(key);outline=installSelectionOutline(api,settings);}else reconcile(id);});const panel=installPanel(api,settings,status),toolShortcuts=installToolShortcuts(api,settings),managerEntries=installManagerEntries(api,settings),ctrlPlacementKeys=installCtrlPlacementKeys(api),quickCurveCompatibility=installQuickCurveCompatibility(api,settings),exactGridPlacement=installExactGridPlacement(api,settings),navigationTransition=installNavigationTransition(api,settings),smoothTransitions=installSmoothTransitions(api,settings);
 const legacySync=event=>{for(const id of modules.keys())if(legacyFor(id))reconcile(id);if(event?.id==='rpe-feel'){active.get('numeric-selectors')?.();active.delete('numeric-selectors');reconcile('numeric-selectors');}};const legacyLoaded=api.on('mod:loaded',legacySync),legacyUnloaded=api.on('mod:unloaded',legacySync);
 return()=>{smoothTransitions();navigationTransition();exactGridPlacement();quickCurveCompatibility();ctrlPlacementKeys();managerEntries();buttonStyle.remove();legacyLoaded();legacyUnloaded();toolShortcuts();panel();off();outline();for(const dispose of [...active.values()].reverse())dispose();active.clear();};
}
