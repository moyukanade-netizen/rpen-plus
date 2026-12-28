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
import{installLineWorkbench}from'./line-workbench.mjs';
import{installStoryboardScene}from'./storyboard-scene.mjs';
import{installShaderWarmup}from'./shader-warmup.mjs';
import{installGpuPreview}from'./gpu-preview.mjs';
import{installRpePreview}from'./rpe-preview.mjs';
import{installOverlapFan}from'./overlap-display.mjs';
import{installNoteToggles}from'./note-toggles.mjs';
import{installNumericSelectors}from'./numeric-selectors.mjs';
import{installEasingRow}from'./easing-selector.mjs';
import{installDirectSampling}from'./direct-sampling.mjs';
import {installTraceRecorder} from './trace-recorder.mjs';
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
import{installLineMinimap}from'./line-minimap.mjs';
import{installInputMapping}from'./input-mapping.mjs';
import{installMultiLinePan}from'./multi-line-pan.mjs';
import {installComparison} from './judge-comparison.mjs';
import {installEventCut} from './event-cut.mjs';
import {installJudgeArea} from './judge-area.mjs';
import{installFormatPaint}from'./format-paint.mjs';
import{installExportIntegration}from'./export-integration.mjs';
import{createSettings}from'./settings.mjs';import{installPanel}from'./panel.mjs';
export function activate(api){
 const buttonStyle=installButtonCompatibility(api),settings=createSettings(api),modules=new Map([['multi-line-pan',installMultiLinePan],['line-minimap',installLineMinimap],['input-mapping',installInputMapping],['audio-beat-tool',installAudioBeatTool],['lobby',installLobby],['event-tool-shortcuts',installEventToolShortcuts],['button-shortcuts',installButtonShortcuts],['overall-shift',installOverallShift],['peak-suppression',installPeakSuppression],['ctrl-curve',(api,settings)=>settings.value('quickCurveMode')==='latched'?installLatchedCurve(api,settings):installCtrlCurve(api)],['batch-shortcuts',installBatchShortcuts],['toolbar-swap',installToolbarSwap],['mod-manager-ui',installModManagerUi],['grid-lines',installGridLines],['rpe-compat',installRpeCompatibility],['new-chart',installNewChart],['tohold',installToHold],['dechord',installDechord],['parents',installParents],['merge-shortcut',installMergeShortcut],['clipboard',installClipboard],['visibility',installVisibility],['freecam',installFreecam],['preview-zoom',installPreviewZoom],['esc-preview',installEscPreview],['line-shortcut',installLineShortcut],['selection-green',installSelectionGreen],['time-zoom',installTimeZoom],['easing-drag',installEasingDrag],['custom-easing',installCustomCurve],['split',installSplit],['bpm',installBpm],['intersection',installIntersection],['hold-decoration',installHoldDecoration],['ab-buttons',installAbButtons],['performance',installPerformance],['shader-warmup',installShaderWarmup],['gpu-preview',installGpuPreview],['rpe-preview',installRpePreview],['overlap-fan',installOverlapFan],['note-toggles',installNoteToggles],['direct-sampling',installDirectSampling],['numeric-selectors',(api,settings)=>{const easing=globalThis.rpenMods?.runtime.loaded.has('rpe-feel')?()=>{}:installEasingRow();try{const numeric=installNumericSelectors(api,settings);return()=>{numeric();easing();};}catch(error){easing();throw error;}}]]),active=new Map(),errors=new Map();
 const inherited=new Map(),legacyFor=id=>id==='bpm'&&globalThis.rpenMods?.runtime.loaded.has('tempo-offset-meter')?'tempo-offset-meter':({split:'one-click-split',bpm:'music-chart',intersection:'measure-intersection','hold-decoration':'hold-endpoint-decoration','ab-buttons':'rpe-feel'}[id]);
 const status=id=>id==='smooth-transitions'?(settings.get(id)?'已启用':'已关闭'):inherited.has(id)?'由旧模组提供':id==='line-shortcut-edit'?(settings.get(id)?settings.get('line-shortcut')?'已启用（依赖选线功能）':"需先开启“Ctrl＋数字选线”":'已关闭'):errors.has(id)?'加载失败：'+errors.get(id):!modules.has(id)?'尚未接入':active.has(id)?'已启用':'已关闭';
 const reconcile=id=>{if(!modules.has(id))return;try{if(!settings.get(id)||(id==='gpu-preview'&&settings.get('rpe-preview'))||(id==='storyboard-preview'&&settings.get('rpe-preview'))){active.get(id)?.();active.delete(id);inherited.delete(id);}else if(legacyFor(id)&&globalThis.rpenMods?.runtime.loaded.has(legacyFor(id))){active.get(id)?.();active.delete(id);inherited.set(id,legacyFor(id));errors.delete(id);return;}else if(!active.has(id)){const duplicate=legacyFor(id);if(duplicate&&globalThis.rpenMods?.runtime.loaded.has(duplicate)){inherited.set(id,duplicate);errors.delete(id);return;}inherited.delete(id);const dispose=modules.get(id)(api,settings);active.set(id,typeof dispose==='function'?dispose:()=>{});}errors.delete(id);}catch(e){errors.set(id,e.message);api.notify('RPEN++ '+id+'：'+e.message,'error');}};
 
 modules.set('judge-area',installJudgeArea);
 modules.set('judge-comparison',installComparison);
 modules.set('event-cut',installEventCut);
 modules.set('format-paint',installFormatPaint);
 modules.set('trace-recorder',installTraceRecorder);
 modules.set('line-workbench',installLineWorkbench);
 modules.set('storyboard-preview',api=>installStoryboardScene(api));
 for(const id of modules.keys())reconcile(id);
 const inspectGpu=api.on('mod:'+api.id+':gpu-preview:diagnostics',()=>{
    if(settings.get('rpe-preview')){api.notify('RPE 式预览已优先接管；判定线加速暂不运行。','info');return;}
    if(!settings.get('gpu-preview')){api.notify('GPU 判定线加速未开启。请在完整预览播放一段后再查看诊断。','info');return;}
    const data=active.get('gpu-preview')?.stats?.();
    if(!data){api.notify('没有 GPU 统计：加速模块未能启动。','warning');return;}
    const labels={'unknown-wrapper':'其他绘制改动','freecam-moving':'Freecam 镜头已移动','overflow':'溢出画面','active-shader':'活跃特效','oversized-canvas':'画布超限','unsupported-view':'不兼容的预览模式','unsupported-host':'不兼容的宿主','gpu-failure':'GPU 提交失败','no-eligible-batch':'未达到同纹理批次条件','unknown-passes':'不兼容的绘制列表'};
    const why=Object.entries(data.reasons??{}).sort(([,a],[,b])=>b-a).slice(0,4).map(([k,n])=>`${labels[k]??k} ${n} 帧`).join('；');
    const total=data.previewFrames??0, percent=total?Math.round(data.frames*100/total):0;
    api.notify(`GPU 命中 ${data.frames}/${total} 帧（${percent}%）；批次 ${data.batches}，失败 ${data.failed}。画布 ${data.canvas?.width??0}×${data.canvas?.height??0}。${why?'回退：'+why+'。':''}${data.unavailable?'未接管：'+(labels[data.unavailable]??data.unavailable)+'。':''}${!total&&!data.unavailable?'请先播放完整预览。':''}`,'info',7500);
  });
  const inspectRpe=api.on('mod:'+api.id+':rpe-preview:diagnostics',()=>{
    const data=active.get('rpe-preview')?.stats?.();
    if(!data){api.notify('RPE 式预览未运行。请先开启并播放完整预览。','info');return;}
    const reasons=Object.entries(data.reasons??{}).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([reason,count])=>`${reason}: ${count}`).join('；');
    api.notify(`RPE 式预览命中 ${data.frames??0}/${data.previewFrames??0} 帧。${data.unavailable?'未接管：'+data.unavailable+'。':''}${reasons?'回退：'+reasons+'。':''}`,'info',7500);
  });
  const inspectStoryboard=api.on('mod:'+api.id+':storyboard-preview:diagnostics',()=>{
     const d=active.get('storyboard-preview')?.stats?.();
     if(!d){api.notify(settings.get('rpe-preview')&&settings.get('storyboard-preview')?'RPE 式预览优先；故事板加速未运行。':'故事板加速未运行。','info');return;}
     const labels={'overflow':'溢出画面','unsupported-view':'不兼容的预览模式','freecam-moving':'Freecam 镜头已移动','unknown-wrapper':'其他绘制改动','small-scene':'判定线未达 512 条','has-notes':'存在音符','scene-state':'场景状态不兼容','unsupported-host':'不兼容的宿主'};
     const why=Object.entries(d.reasons).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,n])=>`${labels[k]??k} ${n} 帧`).join('；');
     api.notify(`故事板快路径 ${d.fast}/${d.fast+d.fallback} 帧；快速采样 ${d.sampleFast} 帧，线号优化 ${d.guideFrames} 帧。${why?'回退：'+why+'。':''}${d.unavailable?labels[d.unavailable]??d.unavailable:!d.fast&&!d.fallback?'请先播放完整预览。':''}`,'info',7500);
   });
   let outline=installSelectionOutline(api,settings);
  const off=settings.onChange(id=>{if(id==='rpe-preview'||id==='gpu-preview'){active.get('storyboard-preview')?.();active.delete('storyboard-preview');if(id==='rpe-preview'&&settings.get(id)){reconcile('gpu-preview');reconcile(id);}else{reconcile(id);if(id==='rpe-preview')reconcile('gpu-preview');}reconcile('storyboard-preview');}else if(id==='quickCurveMode'){active.get('ctrl-curve')?.();active.delete('ctrl-curve');reconcile('ctrl-curve');}else if(id==='lobbyServer'){active.get('lobby')?.();active.delete('lobby');reconcile('lobby');}else if(id==='grid-lines'){outline();for(const key of ['overlap-fan','selection-green']){active.get(key)?.();active.delete(key);}reconcile(id);for(const key of ['selection-green','overlap-fan'])reconcile(key);outline=installSelectionOutline(api,settings);}else reconcile(id);});const panel=installPanel(api,settings,status),toolShortcuts=installToolShortcuts(api,settings),managerEntries=installManagerEntries(api,settings),exportIntegration=installExportIntegration(api,settings),ctrlPlacementKeys=installCtrlPlacementKeys(api),quickCurveCompatibility=installQuickCurveCompatibility(api,settings),exactGridPlacement=installExactGridPlacement(api,settings),navigationTransition=installNavigationTransition(api,settings),smoothTransitions=installSmoothTransitions(api,settings);
 const legacySync=event=>{for(const id of modules.keys())if(legacyFor(id))reconcile(id);if(event?.id==='rpe-feel'){active.get('numeric-selectors')?.();active.delete('numeric-selectors');reconcile('numeric-selectors');}};const legacyLoaded=api.on('mod:loaded',legacySync),legacyUnloaded=api.on('mod:unloaded',legacySync);
 return()=>{inspectStoryboard();inspectRpe();inspectGpu();smoothTransitions();navigationTransition();exactGridPlacement();quickCurveCompatibility();ctrlPlacementKeys();exportIntegration();managerEntries();buttonStyle.remove();legacyLoaded();legacyUnloaded();toolShortcuts();panel();off();outline();for(const dispose of [...active.values()].reverse())dispose();active.clear();};
}
