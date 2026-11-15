import{createChartExport,download}from'@rpen/platform/files.mjs';
import{projectChart}from'./tools/hold-endpoint-decoration/model.mjs';
import{showWebsite,closeWebsites}from'./website.mjs';
export function installManagerEntries(api,settings){
 const manager=globalThis.rpenMods?.manager;if(!manager)throw Error('模组管理器不可用');
 const exportOff=api.commands.register({id:'export-rr',title:'导出RR可读谱面',run:()=>{const e=api.editor;if(!e.hasDocument||e.home){api.notify('请先打开谱面','warning');return;}try{const name=String(e.chartName||e.chart?.META?.name||'chart').replace(/\.(?:json|pez)$/i,'').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_');const chart=projectChart(e.chart,settings.value('holdRrTailOffset'));const result=createChartExport(chart,e.assets??new Map(),e.chartName,{compatibility:'next',format:'pez',compact:true,name:name+'.rr'});download(result.blob,result.name);}catch(error){api.notify('导出失败：'+error.message,'error');}}});
 let closeWebsite=()=>{};const websiteOff=api.commands.register({id:'website',title:'RPEN++官网',run:()=>{closeWebsite();closeWebsite=showWebsite(api);}});const allowed=new Set(['settings','export-rr','website']);const patchOff=api.patch(manager,'renderDetails',original=>function(...args){const selected=this.selected,result=original.apply(this,args);if(selected!==api.id)return result;const commands=[...this.runtime.commands.values()].filter(command=>command.owner===api.id);for(const button of this.details.querySelectorAll(':scope > button'))if(commands.some(command=>!allowed.has(command.id)&&button.textContent===(command.title??command.id)))button.remove();return result;});
 if(manager.dialog.open)manager.renderDetails();return()=>{closeWebsites();closeWebsite();websiteOff();patchOff();exportOff();};
}
