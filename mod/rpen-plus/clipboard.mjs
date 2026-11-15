import{parseShortcut}from'@rpen/core/shortcut-spec.mjs';
import{shortcutFromEvent}from'@rpen/ui/mod-runtime.mjs';
export function installClipboard(api,settings){
 const e=api.editor;
 const textTarget=event=>event.target?.closest?.('input,textarea,select,[contenteditable=true]');
 const off=api.hook('input:before',payload=>{const event=payload.event;if(event.type!=='keydown'||event.isComposing||textTarget(event)||document.querySelector('dialog[open]')||e.home||!e.hasDocument)return;
  const binding=parseShortcut(settings.value('clipboardShortcut')??'ALT&X');
  if(!binding.error&&shortcutFromEvent(event)===binding.value){
   const button=document.querySelector('#clear-clipboard');if(!button)return;payload.handled=true;if(!event.repeat)button.click();return;
  }
 },100);
 return()=>off();
}
