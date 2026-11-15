export function createPeakGraph(context){
 const input=context.createGain(),compressor=context.createDynamicsCompressor(),trim=context.createGain(),wet=context.createGain(),dry=context.createGain();
 compressor.threshold.value=-18;compressor.knee.value=12;compressor.ratio.value=12;compressor.attack.value=.003;compressor.release.value=.18;trim.gain.value=.35;wet.gain.value=1;dry.gain.value=0;
 input.connect(compressor);compressor.connect(trim);trim.connect(wet);wet.connect(context.destination);input.connect(dry);dry.connect(context.destination);
 let enabled=true,closed=false;const set=on=>{if(closed)return;enabled=!!on;const now=context.currentTime;for(const[node,value]of[[wet,enabled?1:0],[dry,enabled?0:1]]){const p=node.gain;if(typeof p.cancelAndHoldAtTime==='function')p.cancelAndHoldAtTime(now);else{p.cancelScheduledValues(now);p.setValueAtTime(p.value,now);}p.linearRampToValueAtTime(value,now+.025);}};
 return{input,set,get enabled(){return enabled;},dispose(){if(closed)return;closed=true;for(const n of[input,compressor,trim,wet,dry])n.disconnect();}};
}
export function installPeakSuppression(api){
 const e=api.editor,audio=e.audio,hits=e.hitSounds;if(!audio?.ensureContext||!hits?.prepare)throw Error('当前编辑器不支持统一预览音频处理');
 let active=true,disposed=false,graph=null,graphContext=null,queued=false;const links=new Map(),offs=[];
 const button=document.createElement('button');button.type='button';button.dataset.rpenPlus='peak-suppression';button.dataset.modInteractive='true';button.dataset.rppButton='text';
 const sync=()=>{button.textContent=active?'峰值压制：开':'峰值压制：原声';button.setAttribute('aria-pressed',String(active));button.title=active?'压低过响峰值；点击切回原声':'原声预览；点击启用峰值压制';button.hidden=e.home||!e.hasDocument;};
 const output=host=>host.limiter??host.filter??host.gain;
 const restoreLink=(node,{context,input})=>{node.connect(context.destination);node.disconnect(input);links.delete(node);};
 const restoreLinks=()=>{for(const[node,link]of links){try{restoreLink(node,link);}catch(error){api.notify('无法恢复预览音频输出：'+error.message,'error');}}};
 const reset=()=>{restoreLinks();graph?.dispose();graph=null;graphContext=null;};
 const connect=()=>{
  if(disposed||!audio.context)return;
  const context=audio.context;
  if(graphContext!==context){reset();graph=createPeakGraph(context);graphContext=context;graph.set(active);}
  const outputs=new Set([output(audio),output(hits)].filter(Boolean));
  for(const[node,link]of links)if(!outputs.has(node))restoreLink(node,link);
  try{
   for(const node of outputs){
    if(links.has(node)||node.context&&node.context!==context)continue;
    node.connect(graph.input);
    try{node.disconnect(context.destination);}catch(error){node.disconnect(graph.input);throw error;}
    links.set(node,{context,input:graph.input});
   }
  }catch(error){reset();throw Error('无法接管预览音频输出：'+error.message);}
 };
 const attach=()=>{try{connect();}catch(error){active=false;graph?.set(false);sync();api.notify(error.message,'error');}};
 offs.push(api.patch(audio,'ensureContext',original=>function(...args){const result=original.apply(this,args);attach();return result;}));
 offs.push(api.patch(hits,'prepare',original=>function(...args){const result=original.apply(this,args);attach();return result;}));
 const mount=()=>{queued=false;if(disposed)return;const classic=document.documentElement.dataset.editorSkin==='rpe-classic',toolbar=document.querySelector('#rpe-classic-toolbar');const parent=classic?toolbar?.children[1]:document.querySelector('.editor-toolbar');if(parent&&button.parentNode!==parent)parent.append(button);button.style.cssText=classic?'position:absolute;left:calc(175px * var(--rc-s));top:calc(72px * var(--rc-s));':'position:static;';sync();};
 const schedule=()=>{if(disposed||queued)return;queued=true;queueMicrotask(mount);};button.onclick=()=>{active=!active;attach();graph?.set(active);sync();};
 const observer=new MutationObserver(changes=>{if(!button.isConnected||changes.some(m=>[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.id==='rpe-classic-toolbar'||n.matches?.('.editor-toolbar')||n.querySelector?.('#rpe-classic-toolbar,.editor-toolbar')))))schedule();});observer.observe(document.querySelector('.transport')?.parentElement??document.body,{childList:true,subtree:true});
 document.addEventListener('rpen-editor-skin-changed',schedule);for(const name of['editor:state','editor:chart','mod:loaded','mod:unloaded'])offs.push(api.on(name,schedule));
 try{connect();mount();}catch(error){disposed=true;observer.disconnect();document.removeEventListener('rpen-editor-skin-changed',schedule);for(const off of offs.reverse())off();restoreLinks();graph?.dispose();button.remove();throw error;}
 return()=>{disposed=true;observer.disconnect();document.removeEventListener('rpen-editor-skin-changed',schedule);for(const off of offs.reverse())off();restoreLinks();graph?.dispose();button.onclick=null;button.remove();};
}
