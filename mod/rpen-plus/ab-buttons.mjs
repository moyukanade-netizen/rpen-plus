import{isRpeClassic}from'./rpe-compat.mjs';
export function installAbButtons(api){
 const e=api.editor;if(globalThis.rpenMods?.runtime.loaded.has('rpe-feel'))throw Error("由旧模组提供");
 let disposed=false,busy=false;const group=document.createElement('span');group.className='rpp-ab';group.dataset.rpenPlus='ab-buttons';group.dataset.modInteractive='true';
 const style=api.style('.rpp-ab{display:inline-flex;gap:5px;align-items:center}.rpp-ab button{padding:2px!important;width:34px;height:30px}.rpp-ab img{width:100%;height:100%;object-fit:contain}');
 const make=(icon,title)=>{const b=document.createElement('button');b.type='button';b.dataset.rppButton='icon';b.title=title;b.setAttribute('aria-label',title);const im=document.createElement('img');im.src=api.package.url('assets/'+icon,'image/png');im.alt='';b.append(im);group.append(b);return b;};
 const a=make('play.png',"预览播放：切入预览并开始播放"),b=make('jump.png',"编辑播放／停止：停止时在编辑区播放，播放时暂停并返回编辑");
 const guard=fn=>async()=>{if(disposed||busy||isRpeClassic(api))return;if(!e.hasDocument){api.notify('请先打开谱面','warning');return;}busy=true;try{await fn();}catch(error){api.notify(error.message,'error');}finally{busy=false;}};
 a.onclick=guard(async()=>{if(!e.preview.visible)e.setPreview(true,{stay:true,autoplay:false});if(!disposed&&!e.audio.playing)await e.play();});
 b.onclick=guard(async()=>{if(e.audio.playing){e.pause();if(e.preview.visible)e.setPreview(false,{stay:true,autoplay:false});}else{if(e.preview.visible)e.setPreview(false,{stay:true,autoplay:false});if(!disposed)await e.play();}});
 api.mount(group,document.querySelector('.transport .transport-group')??document.querySelector('.transport')??document.querySelector('header')??document.body);
 const sync=()=>{const disabled=isRpeClassic(api);group.hidden=disabled;group.style.setProperty('display',disabled?'none':'inline-flex','important');a.disabled=b.disabled=disabled;};const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-editor-skin']});document.addEventListener('rpen-editor-skin-changed',sync);const off=api.on?.('editor:state',sync);sync();
 return()=>{disposed=true;observer.disconnect();document.removeEventListener('rpen-editor-skin-changed',sync);off?.();a.onclick=null;b.onclick=null;group.remove();style.remove();};
}
