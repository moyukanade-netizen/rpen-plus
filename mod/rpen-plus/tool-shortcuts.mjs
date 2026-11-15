import{parseShortcut}from'@rpen/core/shortcut-spec.mjs';import{shortcutFromEvent}from'@rpen/ui/mod-runtime.mjs';
export const SHORTCUT_LABELS={eventStickShortcut:'黏合事件快捷键',eventCutShortcut:'切割事件快捷键',parentsShortcut:'批量父线快捷键',intersectionShortcut:'交点测量快捷键',bpmShortcut:'测速助手快捷键',freecamResetShortcut:'Freecam复位快捷键',dechordShortcut:'去双押快捷键',splitShortcut:'唤出拆线快捷键',clipboardShortcut:'清除剪贴板快捷键',mergeShortcut:'多线合并快捷键',immersiveShortcut:'沉浸模式快捷键',holdTailKey:'端点尾部快捷键',holdHeadKey:'端点头部快捷键'};
export const SHORTCUT_FEATURES={eventStickShortcut:'event-tool-shortcuts',eventCutShortcut:'event-tool-shortcuts',parentsShortcut:'parents',intersectionShortcut:'intersection',bpmShortcut:'bpm',freecamResetShortcut:'freecam',dechordShortcut:'dechord',splitShortcut:'split',clipboardShortcut:'clipboard',mergeShortcut:'merge-shortcut',immersiveShortcut:'immersive',holdTailKey:'hold-decoration',holdHeadKey:'hold-decoration'};
export function focusShortcutControl(input,row=input){
 if(!input||input.disabled||!input.isConnected)return false;
 for(let node=input.parentElement;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
 row?.scrollIntoView?.({block:'center',behavior:'smooth'});input.focus({preventScroll:true});
 row?.animate?.([{outline:'2px solid #00ff00',outlineOffset:'4px'},{outline:'2px solid transparent',outlineOffset:'4px'}],{duration:1800});
 return document.activeElement===input;
}
export function openHostShortcut(api,action){
 const fail=()=>{api.notify('未找到编辑器快捷键“'+action+'”的设置输入框，请在编辑器设置中手动查找。','error');return false;};
 try{
  let modal=document.querySelector('.hotkey-dialog[open]');
  if(!modal){const entry=document.querySelector('#preferences');if(!entry)return fail();entry.click();const advanced=document.querySelector('#advanced-preferences');if(!advanced)return fail();advanced.click();modal=document.querySelector('.hotkey-dialog[open]');}
  if(!modal)return fail();
  const search=modal.querySelector('input[type="search"]');if(search){search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));}
  const problems=modal.querySelector('.hotkey-toolbar input[type="checkbox"]');if(problems?.checked){problems.checked=false;problems.dispatchEvent(new Event('change',{bubbles:true}));}
  const row=[...modal.querySelectorAll('.hotkey-row')].find(node=>node.dataset.action===action),input=row?.querySelector('input[type="text"]');
  return focusShortcutControl(input,row)||fail();
 }catch{return fail();}
}
export function installToolShortcuts(api,settings){return api.hook('input:before',p=>{const e=p.event;if(p.handled||e.type!=='keydown'||e.repeat||e.isComposing||api.editor.home||!api.editor.hasDocument||e.target?.closest?.('input,textarea,select,[contenteditable=true]')||document.querySelector('dialog[open]'))return;const key=shortcutFromEvent(e);for(const[feature,value,selector]of[['parents','parentsShortcut','[data-rpen-plus=parents]'],['intersection','intersectionShortcut','#measure-intersection-tool']]){if(!settings.get(feature))continue;const b=parseShortcut(settings.value(value));if(!b.error&&b.value&&b.value===key){const target=document.querySelector(selector);if(target){p.handled=true;target.click();}return;}}},75);}
