import { libraryImages } from '@rpen/core/asset-library.mjs';
import { restoreSelection } from '@rpen/application/selection-history.mjs';
import { openLineWorkbench } from './line-workbench-view.mjs';

export function installLineWorkbench(api) {
  const e=api.editor, doc=document;
  let active;
  const notify=(message,level='info')=>api.notify?.(message,level);
  function click(event){
    const entry=event.target?.closest?.('button[data-pane="lines"]');
    const session=e?.session, panel=e?.linePanel;
    if(!entry||entry.disabled||event.defaultPrevented||!e.hasDocument||!panel||!session||session.largeDocument||session.largeMode||e.largeMode||
       !Array.isArray(session.chart?.judgeLineList)||!session.chart.judgeLineList.length||typeof session.commit!=='function'||typeof session.selectionState!=='function'||
       (!active&&doc.querySelector('dialog[open]')))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(active)return;
    const chart=session.chart, assets=e.assets??new Map(), chartName=e.chartName??'';
    const source={session,chart,assets,chartName};
    const isCurrent=()=>e.hasDocument&&e.session===session&&session.chart===chart&&!session.largeDocument&&(e.assets??assets)===assets&&(e.chartName??'')===chartName;
    const assertCurrent=()=>{if(!isCurrent())throw Error('当前谱面或素材已变化，关闭工作台后重新打开。');};
    try{
      active=openLineWorkbench(doc,source,{isCurrent,assertCurrent,textures:[...new Set(['line.png',...libraryImages(assets,chart,chartName).map(([name])=>name)])],
        onClose(){active=undefined;if(entry.isConnected)entry.focus();},
        commit(next,index){
          assertCurrent();if(next===chart)return;
          const refresh=next.judgeLineList.length!==chart.judgeLineList.length||next.judgeLineList.some((line,i)=>line.Texture!==chart.judgeLineList[i]?.Texture);
          const before=session.selectionState();
          session.lineIndex=Math.min(Math.max(0,index),next.judgeLineList.length-1);
          session.selection?.clear();session.eventSelection?.clear();
          try{
            const result=session.commit('判定线高级编辑',next,before);
            if(result===false||session.chart===chart)throw Error('宿主未接受本次修改，草稿已保留。');
          }catch(error){if(session.chart===chart)restoreSelection(session,before);throw error;}
          if(refresh)try{Promise.resolve(panel.afterTexture?.()).catch(error=>notify(error.message,'error'));}catch(error){notify(error.message,'error');}
          notify('已提交判定线修改，可用宿主撤销。','success');
        }});
    }catch(error){notify(`判定线工作台无法打开：${error.message}`,'error');panel.host?.ownerDocument===doc&&entry.onclick?.call(entry);}
  }
  doc.addEventListener('click',click,true);
  return ()=>{doc.removeEventListener('click',click,true);active?.close();};
}
