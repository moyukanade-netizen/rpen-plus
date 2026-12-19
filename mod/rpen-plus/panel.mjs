import{effectiveHostShortcuts}from'./host-shortcuts.mjs';
import{focusShortcutControl,openHostShortcut}from'./tool-shortcuts.mjs';
import{isolatePanelStyle}from'./panel-style.mjs';
import{showWebsite}from'./website.mjs';
import{FEATURES,DEFAULTS}from'./settings.mjs';
import{parseShortcut}from'@rpen/core/shortcut-spec.mjs';
import{formatShortcut}from'@rpen/ui/mod-runtime.mjs';
import{isRpeClassic}from'./rpe-compat.mjs';
const USAGE = {
  'preview-zoom': "将鼠标移至预览画面，按住 Shift 并滚动滚轮缩放视图。",
  'new-chart': "点击新建谱面时打开初始化浮窗，按需填写项目并确认；留空项使用默认值。",
  'rpe-compat': "RPE Classic · 经典编辑布局优化适配：可自定义右侧工具顺序，首次使用沿用原先优化排布；可保存排序或恢复默认，并适配数字输入控件。",
  'direct-sampling': "先选中移动或旋转事件，再左键双击进入取样（兼容 Ctrl＋双击进入 start）。进入预览取样后，左键确认写 end、右键确认写 start，均按吸附网格对齐；旋转先取第一个参考点，再在第二个参考点用左／右键决定写 end／start；取样浮层可切换直角／圆形网格，吸附跟随当前可见格线。",
  'numeric-selectors': "在数字列表、设置数值拖条和多线单线宽度旁直接输入，回车确认。",
  'multi-line-pan': "在多线编辑区空白处拖动鼠标平移所有列；默认左键，可改中键或右键，可一键居中或复位。", 
  'note-toggles': "在音符属性面板直接点击“上方／下方”与“真实／虚假”横向按钮切换属性。",
  freecam: "Ctrl＋左键拖动平移镜头；Shift＋左键拖动绕谱面原点旋转；点击“Freecam 复位”还原。",
  clipboard: "按下方设置的快捷键一键清空剪贴板。",
  tohold: "选中音符后点击批量工具中的 ToHold，按参数区设定的拍长转换为 Hold。",
  dechord: "选中音符后右键打开时间轴菜单运行“RPEN++ 去双押”：保留同拍最左侧音符，其余按设定步长依次后移。",
  'selection-green': "在编辑时间轴将选中音符高亮为绿色；可在上方“可选参数”中开启选中描边。",
  'overlap-fan': "在编辑时间轴自动错开显示近重叠的 Tap／Flick／Drag 以便点选。",
  'custom-easing': "在曲线音符生成面板或 speed 事件中使用自定义缓动曲线与截取区间。",
  'easing-drag': "在事件属性面板的缓动预览图上拖动左右边界，实时调整截取范围，松开即完成。",
  'time-zoom': "在播放倍速下拉菜单中选择扩展倍速（1/64x～32x）；若当前音频环境不支持会自动回退并提示。",
  parents: "在谱面工具侧栏打开“批量绑定父线”，选择父线并通过列表或表达式批量指定子线。",
  'grid-lines': "在横线数量输入框填写所需细分线数；高密度网格将按可见像素优化绘制。",
  'rpe-preview': "默认关闭。完整预览使用 WebGL 绘制背景、判定线、Note 和 Hold。遇到不兼容效果时切回原生预览；与 GPU 判定线加速二选一。",
  'gpu-preview': "默认关闭。完整预览的静态同纹理判定线成组染色。启用溢出画面或遇到活跃特效、空间工具及不兼容绘制时走原生。",
  'shader-warmup': "默认关闭。打开完整预览，在内置特效生效前暂停并停留，空闲时尝试预热。直接跳进生效段仍可能卡顿。",
  performance: "建立判定线贴图索引；素材列表、详情和贴图选择为超大静态 PNG 生成小图。", 
  'merge-shortcut': "在多线音符编辑视图下，按下方设置的快捷键切换合并显示。",
  visibility: "在预览区通过 Line Visible、Hide Unselected、Hide Note 按钮快速切换判定线与音符的显示状态。",
  'esc-preview': "在编辑界面按 Esc 保持当前时间切回预览；若焦点在输入框或弹窗内则优先取消输入或关闭弹窗。",
  'mod-manager-ui': "在模组管理窗口搜索名称、作者或 ID，按状态或来源筛选模组，并支持检查外部模组市场更新。",
  'format-paint': '选择源事件，点击一次格式刷，再点选或框选目标。目标起拍不变，长度、数值和曲线按同类型源事件的起拍顺序循环套用。按 Esc 退出。',
  split: "选中音符后通过时间轴右键菜单或快捷键打开“拆线”，按正常下落或绑线方式拆分到新建或已有判定线。",
  'ab-buttons': "在顶部工具栏使用“预览播放”与“编辑播放／停止”按钮快速切换播放状态（RPE 经典皮肤或旧模组已提供时自动跳过）。",
  intersection: "在谱面工具面板打开“交点测量”，输入拍数并选择两条判定线以计算、复制或保存交点坐标。",
  bpm: "点击“测 BPM”或按 Ctrl+Shift+B 分析当前谱面音频，在候选值中确认后再写入 BPM。",
  'hold-decoration': "将鼠标移至音符编辑区，按下方设置的头部／尾部快捷键放置 Hold 端点花饰，在导出窗口勾选“RR 可读端点花饰”即可生成适配文件。",
  'line-shortcut': "按住 Ctrl 加数字键快速切换判定线，连续输入多位数字时保留编辑器原生选线行为。",
  'line-shortcut-edit': "需先开启“Ctrl＋数字选线”；在预览界面按 Ctrl＋数字选线后自动切回该判定线的编辑视图。",
};
const HTML="      <header class=\"rpp-head\">\n        <div class=\"rpp-brand\"><h2 id=\"rpp-title\">RPEN++</h2><span>功能与快捷键</span></div>\n        <div class=\"rpp-search\">\n          <svg viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"><circle cx=\"7\" cy=\"7\" r=\"4.8\"/><path d=\"m10.6 10.6 3.6 3.6\"/></svg>\n          <input class=\"rpp-input\" id=\"rpp-search\" type=\"search\" placeholder=\"搜索功能名称、说明或分类…\" aria-label=\"搜索 RPEN++ 功能\">\n          <button type=\"button\" class=\"rpp-btn ghost icon rpp-clear\" id=\"rpp-clear\" aria-label=\"清除搜索\" hidden>\n            <svg viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"><path d=\"m4 4 8 8M12 4l-8 8\"/></svg></button>\n        </div>\n        <div class=\"rpp-head-actions\">\n          <span class=\"rpp-count\" id=\"rpp-count\" aria-live=\"polite\"></span>\n          <button type=\"button\" class=\"rpp-btn\" id=\"rpp-all-on\">全部开启</button>\n          <button type=\"button\" class=\"rpp-btn\" id=\"rpp-all-off\">全部关闭</button>\n          <span class=\"rpp-vsep\"></span>\n          <button type=\"button\" class=\"rpp-btn ghost\" id=\"rpp-close\">关闭</button>\n        </div>\n      </header>\n\n      <div class=\"rpp-main\">\n        <nav class=\"rpp-nav\" id=\"rpp-nav\" aria-label=\"功能分类\"></nav>\n        <div class=\"rpp-content\">\n          <div class=\"rpp-listwrap\">\n            <p class=\"rpp-conflict\" id=\"rpp-conflict\" aria-live=\"polite\" hidden></p>\n            <div class=\"rpp-list\" id=\"rpp-list\"></div>\n          </div>\n          <aside class=\"rpp-aside\" id=\"rpp-aside\" aria-label=\"用法、快捷键与参数\"></aside>\n        </div>\n      </div>\n\n      <div class=\"rpp-rec-hint\" id=\"rpp-rec-hint\" role=\"status\" hidden></div>\n      <div class=\"rpp-confirm-layer\" id=\"rpp-confirm\" hidden>\n        <div class=\"rpp-confirm\" role=\"alertdialog\" aria-modal=\"true\" aria-labelledby=\"rpp-confirm-title\" aria-describedby=\"rpp-confirm-desc\">\n          <h3 id=\"rpp-confirm-title\"></h3>\n          <p id=\"rpp-confirm-desc\"></p>\n          <div class=\"rpp-confirm-actions\">\n            <button type=\"button\" class=\"rpp-btn\" id=\"rpp-confirm-no\">取消</button>\n            <button type=\"button\" class=\"rpp-btn accent\" id=\"rpp-confirm-yes\"></button>\n          </div>\n        </div>\n      </div>\n";
export function installPanel(api,settings,status){const style=api.style(isolatePanelStyle()),entry=document.createElement('button'),classic=document.createElement('button');entry.textContent=classic.textContent='RPEN++';const mark=document.createElement('img');mark.src=api.package.url('assets/rpen-plus.svg','image/svg+xml');mark.alt='';mark.style.cssText='width:20px;height:20px;vertical-align:middle;margin-right:5px';entry.prepend(mark);entry.dataset.rpenPlus='settings-entry';classic.dataset.rpenPlus='classic-settings-entry';classic.className='rpp-classic-entry';for(const n of[entry,classic]){n.type='button';n.dataset.modInteractive='true';n.title='RPEN++ 功能与快捷键';}api.mount(entry,document.querySelector('#settings')?.parentElement??document.querySelector('header')??document.body);api.mount(classic);let dialog=null,cleanupDialog=()=>{};let classicSlot=null;const syncEntry=()=>{const enabled=isRpeClassic(api),home=document.querySelector('#rpe-classic-home');classic.hidden=!enabled||!home;if(enabled&&home){if(!classicSlot||classicSlot.parentNode!==home){classicSlot?.remove();classicSlot=document.createElement('div');classicSlot.className='rc-slot rc-positioned rc-home-slot';classicSlot.dataset.rcPage='1';classicSlot.style.cssText='--rc-x:22.6;--rc-y:518.8;--rc-w:250;--rc-h:100;';home.append(classicSlot);classicSlot.append(classic);classic.style.cssText='position:relative!important;isolation:isolate!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;padding:0!important;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;color:#fff!important;font:calc(30px * var(--rc-s)) var(--rpen-font-family)!important;letter-spacing:normal!important;text-shadow:none!important;';;}classicSlot.hidden=home.dataset.page!=='1';}else{classicSlot?.remove();classicSlot=null;document.body.append(classic);}};const observer=new MutationObserver(syncEntry);observer.observe(document.documentElement,{attributes:true,subtree:true,attributeFilter:['data-editor-skin','data-page']});document.addEventListener('rpen-editor-skin-changed',syncEntry);const offState=api.on('editor:state',syncEntry);syncEntry();const open=(target)=>{cleanupDialog();const owned=document.createElement('dialog');dialog=owned;owned.className='rpp-panel';owned.dataset.modInteractive='true';owned.setAttribute('aria-labelledby','rpp-title');owned.innerHTML=HTML;document.body.append(owned);
const DEFAULT_VALUES=DEFAULTS.values;
const SHORTCUTS=[['eventStickShortcut','黏合事件快捷键'],['eventCutShortcut','切割事件快捷键'],['bpmShortcut','测速助手快捷键'],['parentsShortcut','批量父线快捷键'],['intersectionShortcut','交点测量快捷键'],['freecamResetShortcut','Freecam复位快捷键'],['dechordShortcut','去双押快捷键'],['splitShortcut','唤出拆线快捷键'],['mergeShortcut','多线合并快捷键'],['clipboardShortcut','清除剪贴板快捷键'],['holdTailKey','端点尾部快捷键'],['holdHeadKey','端点头部快捷键']];
const FEATURE_SHORTCUTS={'event-tool-shortcuts':['eventStickShortcut','eventCutShortcut'],bpm:['bpmShortcut'],parents:['parentsShortcut'],intersection:['intersectionShortcut'],freecam:['freecamResetShortcut'],dechord:['dechordShortcut'],split:['splitShortcut'],'merge-shortcut':['mergeShortcut'],clipboard:['clipboardShortcut'],'hold-decoration':['holdTailKey','holdHeadKey']};
const INLINE_CAP={holdTailKey:'尾部',holdHeadKey:'头部'};
const PARAMS=[
 ['ToHold',[['holdLength',"ToHold 默认长度（拍）"]]],
 ['去双押',[['dechordStep','去双押步长（拍）']]],
 ['拆线速度拟合',[['splitLeadBeats','提前下落（拍，默认4）'],['splitFitPrecision','位置误差（坐标，默认0.01）'],['splitFitDensity','最大细分密度（份/拍，默认256）'],['splitFitSubdivisions','每次细分倍率（默认2）']]],
 ['编辑显示',[['selectionOutline',"选中音符描边"]]],
 ['测速助手',[['bpmMin',"测速最低 BPM"],['bpmMax',"测速最高 BPM"],['bpmMaxSeconds','测速取样秒数'],['bpmRound','测速结果取整']]],
 ['交点测量',[['intersectionDecimals','交点小数位数']]],
 ['端点花饰',[['holdRrTailOffset','端点尾部偏移']]]
];
const AVAILABLE=FEATURES.filter(f=>f.id!=='immersive');
const GROUPS=[...new Set(AVAILABLE.map(f=>f.group))];
const KEY_OWNER=Object.fromEntries(Object.entries(FEATURE_SHORTCUTS).flatMap(([fid,keys])=>keys.map(k=>[k,fid])));
const labelOf=key=>SHORTCUTS.find(([k])=>k===key)?.[1]??key;
const featureOf=id=>FEATURES.find(f=>f.id===id);
const pretty=spec=>{try{return formatShortcut(spec)||'';}catch{return String(spec??'');}};
const kindOf=text=>text.startsWith('由旧模组')?'legacy':text.startsWith('加载失败')?'error':(text.startsWith('需先')||text.startsWith('待启用'))?'dep':text.startsWith('已启用')?'on':'off';
const notify=msg=>api.notify(msg,'error');
const $=id=>owned.querySelector('#'+id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(cls==='rpp-switch')n.style.cssText='width:34px!important;min-width:34px!important;max-width:34px!important;inline-size:34px!important;min-inline-size:34px!important;max-inline-size:34px!important;height:18px!important;min-height:18px!important;padding:0!important;appearance:none!important;';if(text!=null)n.textContent=text;return n;};
const ICON={
  rec:'<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="4" fill="currentColor"/><circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  reset:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5"/><path d="M3 2.5v3h3"/></svg>',
  warn:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 1.8 14.6 13.6H1.4Z" stroke-linejoin="round"/><path d="M8 6.2v3.6M8 11.4v.4" stroke-linecap="round"/></svg>'
};
const panel=owned,list=$('rpp-list'),nav=$('rpp-nav'),aside=$('rpp-aside'),search=$('rpp-search');
let category='',currentId=null,recording=null;
const rows=new Map(),controls=new Set();
function enabledBindings(){const b={};for(const[fid,keys]of Object.entries(FEATURE_SHORTCUTS))if(settings.get(fid))for(const k of keys)b[k]=settings.value(k);return b;}
function focusBinding(key){
  stopRecording();search.value='';category='';renderNav();renderList();setCurrent(KEY_OWNER[key]);
  const control=[...controls].find(c=>c.key===key&&list.contains(c.wrap))??[...controls].find(c=>c.key===key&&c.wrap.isConnected);
  if(!focusShortcutControl(control?.input,control?.wrap))notify('未找到“'+labelOf(key)+'”的设置输入框');
}
function conflictLink(label,run){const link=el('button','',label);link.type='button';link.style.cssText='border:0;background:transparent;color:inherit;text-decoration:underline;cursor:pointer;font:inherit;padding:0 2px;';link.onclick=run;return link;}
function updateConflicts(){
  const box=$('rpp-conflict'),b=enabledBindings(),out=[],entries=Object.entries(b),host=effectiveHostShortcuts(api.editor.preferences);
  const add=(key,value,label,jump)=>{const line=el('span','');line.style.display='block';line.append(conflictLink(labelOf(key),()=>focusBinding(key)),document.createTextNode('：'+pretty(value)+' 与“'),conflictLink(label,jump),document.createTextNode('”冲突，请更换按键'));out.push(line);};
  let batch={};try{batch=JSON.parse(settings.value('batchShortcutBindings')??'{}');}catch{}
  for(let i=0;i<entries.length;i++){const[key,spec]=entries[i],v=parseShortcut(spec).value;if(!v)continue;
    for(const[action,hs]of Object.entries(host))if(parseShortcut(hs).value===v)add(key,v,'编辑器：'+action,()=>{closePanel();openHostShortcut(api,action);});
    for(const[other,os]of entries.slice(i+1))if(parseShortcut(os).value===v)add(key,v,labelOf(other),()=>focusBinding(other));
    if(settings.get('batch-shortcuts')&&batch&&typeof batch==='object')for(const[action,bs]of Object.entries(batch))if(typeof bs==='string'&&parseShortcut(bs).value===v){const name=[...(document.querySelector('#batch-action')?.options??[])].find(o=>o.value===action)?.textContent?.trim()||action;add(key,v,'批量操作：'+name,()=>{closePanel();api.emit('batch-shortcuts:open',{action});});}
  }
  box.hidden=!out.length;box.innerHTML=ICON.warn;box.append(...out);
}
function syncControls(){
  for(const c of controls){if(!c.wrap.isConnected){controls.delete(c);continue;}
    const v=settings.value(c.key)??'';if(document.activeElement!==c.input||c.wrap.classList.contains('is-rec'))c.input.value=pretty(v);
    c.reset.disabled=v===DEFAULT_VALUES[c.key];}
  updateConflicts();
}
function setFieldError(key,msg){for(const c of controls)if(c.key===key){c.input.setAttribute('aria-invalid',String(!!msg));if(c.err)c.err.textContent=msg||'';}}
function saveShortcut(key,value){
  try{
    const parsed=parseShortcut(value);if(parsed.error)throw Error(parsed.error);
    if(parsed.value){
      const hit=Object.entries(effectiveHostShortcuts(api.editor.preferences)).find(([,s])=>parseShortcut(s).value===parsed.value);if(hit)throw Error("快捷键与编辑器“"+hit[0]+"”冲突，请更换按键");
      const other=Object.entries(enabledBindings()).find(([n,s])=>n!==key&&parseShortcut(s).value===parsed.value);if(other)throw Error("快捷键与“"+labelOf(other[0])+"”冲突，请更换按键");
      if(settings.get('batch-shortcuts')){let map={};try{map=JSON.parse(settings.value('batchShortcutBindings')??'{}');}catch{}const hit=Object.entries(map??{}).find(([,s])=>typeof s==='string'&&parseShortcut(s).value===parsed.value);if(hit)throw Error('快捷键与批量操作“'+hit[0]+'”冲突，请更换按键');}
    }
    settings.setValue(key,parsed.value);setFieldError(key,'');return true;
  }catch(e){notify(e.message);setFieldError(key,e.message);
    const v=parseShortcut(value).value;if(v)for(const c of controls)if(c.key===key&&c.err){
      for(const[action,spec]of Object.entries(effectiveHostShortcuts(api.editor.preferences)))if(parseShortcut(spec).value===v)c.err.append(document.createTextNode(' '),conflictLink('编辑器：'+action,()=>{closePanel();openHostShortcut(api,action);}));
      for(const[other,spec]of Object.entries(enabledBindings()))if(other!==key&&parseShortcut(spec).value===v)c.err.append(document.createTextNode(' '),conflictLink(labelOf(other),()=>focusBinding(other)));
      if(settings.get('batch-shortcuts')){let map={};try{map=JSON.parse(settings.value('batchShortcutBindings')??'{}');}catch{}for(const[action,spec]of Object.entries(map??{}))if(typeof spec==='string'&&parseShortcut(spec).value===v){const name=[...(document.querySelector('#batch-action')?.options??[])].find(o=>o.value===action)?.textContent?.trim()||action;c.err.append(document.createTextNode(' '),conflictLink('批量操作：'+name,()=>{closePanel();api.emit('batch-shortcuts:open',{action});}));}}
    }
    return false;}
  finally{syncControls();}
}
function stopRecording(){
  if(!recording)return;document.removeEventListener('keydown',recording.listener,true);
  recording.wrap.classList.remove('is-rec');recording.btn.setAttribute('aria-pressed','false');recording.input.placeholder='未设置';
  $('rpp-rec-hint').hidden=true;recording=null;syncControls();
}
function startRecording(key,wrap,input,btn){
  const cancel=recording?.btn===btn;stopRecording();if(cancel)return;
  wrap.classList.add('is-rec');btn.setAttribute('aria-pressed','true');input.value='';input.placeholder='按下按键…';
  const hint=$('rpp-rec-hint');const show=combo=>{hint.replaceChildren(el('span','',labelOf(key)+'　请按下快捷键（Esc 取消）'));if(combo){const k=el('kbd','',combo);hint.append(k);}};show('');hint.hidden=false;
  const listener=e=>{
    e.preventDefault();e.stopImmediatePropagation();
    if(e.key==='Escape'){stopRecording();return;}
    const mods=[...(e.ctrlKey||e.metaKey?['Ctrl']:[]),...(e.altKey?['Alt']:[]),...(e.shiftKey?['Shift']:[])];
    if(e.isComposing||e.repeat||['Control','Alt','Shift','Meta','AltGraph'].includes(e.key)){show(mods.join('+')+(mods.length?'+…':''));return;}
    const k=e.key===' '?'SPACE':e.key;
    const spec=[...(e.ctrlKey||e.metaKey?['CTRL']:[]),...(e.altKey?['ALT']:[]),...(e.shiftKey?['SHIFT']:[]),k].join('&');
    if(saveShortcut(key,spec))stopRecording();
  };
  recording={btn,wrap,input,listener};document.addEventListener('keydown',listener,true);
}
function keyField(key,cap){
  const label=labelOf(key),wrap=el('div','rpp-key');
  if(cap)wrap.append(el('span','rpp-key-cap',cap));
  const input=el('input','rpp-input');input.type='text';input.placeholder='未设置';input.setAttribute('aria-label',label);input.spellcheck=false;
  input.onchange=()=>{stopRecording();saveShortcut(key,input.value);};
  input.onkeydown=e=>{if(e.key==='Escape'&&input.value!==pretty(settings.value(key))){e.stopPropagation();e.preventDefault();input.value=pretty(settings.value(key));setFieldError(key,'');}};
  const rec=el('button','rpp-btn icon');rec.type='button';rec.innerHTML=ICON.rec;rec.title='录制按键';rec.setAttribute('aria-label','录制'+label);rec.setAttribute('aria-pressed','false');
  rec.onclick=()=>startRecording(key,wrap,input,rec);
  const reset=el('button','rpp-btn icon');reset.type='button';reset.innerHTML=ICON.reset;reset.title='恢复默认：'+pretty(DEFAULT_VALUES[key]);reset.setAttribute('aria-label','重置'+label);
  reset.onclick=()=>{stopRecording();saveShortcut(key,DEFAULT_VALUES[key]);};
  wrap.append(input,rec,reset);
  const c={key,wrap,input,reset,err:null};controls.add(c);return c;
}
function renderNav(){
  nav.replaceChildren(el('div','rpp-nav-label','功能分类'));
  for(const g of ['',...GROUPS]){
    const fs=AVAILABLE.filter(f=>!g||f.group===g),on=fs.filter(f=>settings.get(f.id)).length;
    const b=el('button','rpp-cat');b.type='button';b.setAttribute('aria-current',String(category===g));
    const n=el('span','n');n.innerHTML=`<i>${on}</i>/${fs.length}`;n.title=`已开启 ${on} 项，共 ${fs.length} 项`;
    b.append(el('span','',g||'全部分类'),n);b.onclick=()=>{category=g;renderNav();renderList();};nav.append(b);
  }
}
function updateCount(){const on=AVAILABLE.filter(f=>settings.get(f.id)).length;$('rpp-count').innerHTML=`已开启 <b>${on}</b> / ${AVAILABLE.length}`;}
function updateRow(id){
  const r=rows.get(id);if(!r)return;const text=status(id),kind=kindOf(text);
  r.check.checked=settings.get(id);for(const b of r.row.querySelectorAll('[data-configure-feature]'))b.disabled=!settings.get(id);r.row.dataset.kind=kind;r.pill.dataset.kind=kind;r.pillText.textContent=text;r.pill.title=text;
  if(id===currentId)renderUsage();
}
function renderList(){
  stopRecording();list.replaceChildren();rows.clear();
  const q=search.value.trim().toLowerCase();$('rpp-clear').hidden=!q;
  const visible=[];
  for(const g of GROUPS){
    if(category&&category!==g)continue;
    const fs=AVAILABLE.filter(f=>f.group===g&&[f.title,f.description,f.group,USAGE[f.id]].join(' ').toLowerCase().includes(q));
    if(!fs.length)continue;
    const section=el('section','rpp-category');list.append(section);const h=el('h3','rpp-group',g);h.append(el('span','n',String(fs.length)));section.append(h);
    for(const f of fs){
      visible.push(f.id);
      const row=el('div','rpp-row');row.dataset.id=f.id;row.title=USAGE[f.id]??f.description;
      const check=el('input','rpp-switch');check.type='checkbox';check.id='rpp-f-'+f.id;check.setAttribute('role','switch');
      check.onchange=()=>{settings.set(f.id,check.checked);updateRow(f.id);if(f.id==='line-shortcut')updateRow('line-shortcut-edit');renderNav();updateCount();syncAsideIdle();updateConflicts();};
      const text=el('div','rpp-row-text');const name=el('label','rpp-row-title',f.title);name.htmlFor=check.id;
      text.append(name,el('span','rpp-row-desc',f.description),el('span','rpp-row-usage',USAGE[f.id]??f.description));
      if(f.id==='judge-area'){
        const fields=el('div','rpp-judge-fields');
        fields.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(156px,100%),1fr));gap:8px 14px;width:100%;margin-top:9px';
        for(const [key,label,min,max] of [['judgeLead','提前时间（毫秒）',1,10000],['judgeOpacity','不透明度（%）',0,100],['judgeWidth','宽度（%）',1,500],['judgeColor','颜色']]){
          const field=el('label','',label),input=el('input','rpp-input');
          field.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:12px;min-width:0';
          input.type=min==null?'color':'number';input.setAttribute('aria-label',label);input.value=settings.value(key);
          input.style.cssText='width:74px;min-width:0;height:28px;box-sizing:border-box;padding:2px 5px';
          if(min!=null){input.min=min;input.max=max;input.step=1;input.required=true;input.title=`${min}–${max}`;}
          input.onchange=event=>{event.stopPropagation();try{if(input.checkValidity())settings.setValue(key,min==null?input.value:input.valueAsNumber);else notify(`${label}请输入 ${min}–${max} 的整数`);}catch(error){notify(error.message);}input.value=settings.value(key);};
          field.append(input);fields.append(field);
        }
        fields.onclick=event=>event.stopPropagation();text.append(fields);
      }
      if(f.id==='trace-recorder')for(const [key,label,items] of [['traceCanvas','录制画布',[['preview','谱面预览'],['standalone','独立画布']]],['traceStraight','直线键',['Shift','Ctrl','Alt'].map(x=>[x,x])]]){
        const select=el('select','rpp-input');select.setAttribute('aria-label',label);
        for(const [value,title] of items)select.add(new Option(label+'：'+title,value));
        select.value=settings.value(key);select.onchange=event=>{event.stopPropagation();settings.setValue(key,select.value);};select.onclick=event=>event.stopPropagation();text.append(select);
      }
      const keys=el('div','rpp-row-keys');if(f.id==='rpe-preview'){const inspect=el('button','rpp-btn','查看预览后端诊断');inspect.type='button';inspect.onclick=()=>api.emit('rpe-preview:diagnostics');keys.append(inspect);}if(f.id==='storyboard-preview'){const button=el('button','rpp-btn','查看故事板命中诊断');button.type='button';button.onclick=()=>api.emit('storyboard-preview:diagnostics');keys.append(button);}if(f.id==='gpu-preview'){const inspect=el('button','rpp-btn','查看 GPU 命中诊断');inspect.type='button';inspect.onclick=()=>api.emit('gpu-preview:diagnostics');keys.append(inspect);}if(f.id==='multi-line-pan'){const mouse=el('select','rpp-input');mouse.setAttribute('aria-label','多线平移鼠标键');for(const[value,label]of[['left','左键'],['middle','中键'],['right','右键']]){const option=el('option','',label);option.value=value;mouse.append(option);}mouse.value=settings.value('multiLinePanButton');mouse.onchange=()=>settings.setValue('multiLinePanButton',mouse.value);keys.append(mouse);}if(f.id==='input-mapping'){const configure=el('button','rpp-btn','配置输入映射');configure.type='button';configure.dataset.configureFeature=f.id;configure.disabled=!settings.get(f.id);configure.onclick=()=>{closePanel();api.emit('input-mapping:open');};keys.append(configure);}
      for(const k of FEATURE_SHORTCUTS[f.id]??[])keys.append(keyField(k,INLINE_CAP[k]).wrap);if(f.id==='ctrl-curve'){const mode=el('select','rpp-input');mode.setAttribute('aria-label','快捷曲线生成形态');for(const[value,label]of[['double-ctrl','双Ctrl两点（默认）'],['latched','Ctrl首点后持续预览']]){const option=el('option','',label);option.value=value;mode.append(option);}mode.value=settings.value('quickCurveMode');mode.onchange=()=>settings.setValue('quickCurveMode',mode.value);keys.append(mode);}if(f.id==='lobby'){const placement=el('select','rpp-input');placement.setAttribute('aria-label','大厅入口位置');for(const[value,label]of[['floating','大厅入口：浮球'],['top','大厅入口：顶部按钮']]){const option=el('option','',label);option.value=value;placement.append(option);}placement.value=settings.value('lobbyEntryMode');placement.onchange=()=>settings.setValue('lobbyEntryMode',placement.value);keys.append(placement);const address=el('input','rpp-input');address.type='url';address.value=settings.value('lobbyServer');address.setAttribute('aria-label','大厅服务地址');address.placeholder='https://lobby.concertor.uk';address.onchange=()=>{try{settings.setValue('lobbyServer',address.value.trim());}catch(error){notify(error.message);address.value=settings.value('lobbyServer');}};keys.append(address);const configure=el('button','rpp-btn','打开联机大厅');configure.type='button';configure.dataset.configureFeature=f.id;configure.disabled=!settings.get(f.id);configure.onclick=()=>{closePanel();api.emit('lobby:open');};keys.append(configure);}if(f.id==='button-shortcuts'){const configure=el('button','rpp-btn','配置按钮快捷键');configure.type='button';configure.dataset.configureFeature=f.id;configure.disabled=!settings.get(f.id);configure.onclick=()=>{closePanel();api.emit('button-shortcuts:open');};keys.append(configure);}if(f.id==='rpe-compat'){const configure=el('button','rpp-btn','配置右侧工具排布');configure.type='button';configure.dataset.configureFeature=f.id;configure.disabled=!settings.get(f.id);configure.onclick=()=>{closePanel();api.emit('classic-layout:open');};keys.append(configure);}if(f.id==='batch-shortcuts'){const configure=el('button','rpp-btn','配置快捷键');configure.type='button';configure.dataset.configureFeature=f.id;configure.disabled=!settings.get(f.id);configure.onclick=()=>{closePanel();api.emit('batch-shortcuts:open');};keys.append(configure);}
      const stateBox=el('div','rpp-row-state'),pill=el('span','rpp-state'),pillText=el('span');pill.append(pillText);stateBox.append(pill);
      row.append(check,text,keys,stateBox);
      row.addEventListener('pointerenter',()=>{if(panel.clientWidth>1280)setCurrent(f.id);});
      row.addEventListener('focusin',()=>setCurrent(f.id));
      section.append(row);rows.set(f.id,{row,check,pill,pillText});updateRow(f.id);
    }
  }
  if(!visible.length){
    const empty=el('div','rpp-empty');empty.append(el('span','','没有匹配的功能'));
    const clr=el('button','rpp-btn','清除搜索与分类');clr.type='button';clr.onclick=()=>{search.value='';category='';renderNav();renderList();search.focus();};
    empty.append(clr);list.append(empty);
  }
  if(!visible.includes(currentId))currentId=visible[0]??null;
  for(const[id,r]of rows)r.row.classList.toggle('is-current',id===currentId);
  renderUsage();syncControls();
}
function setCurrent(id){if(currentId===id)return;rows.get(currentId)?.row.classList.remove('is-current');currentId=id;rows.get(id)?.row.classList.add('is-current');renderUsage();}
let usageSec,kitems=[];
function renderUsage(){
  if(!usageSec)return;usageSec.replaceChildren(el('div','rpp-sec-head','用法'));
  const f=currentId&&featureOf(currentId);if(!f){usageSec.append(el('p','rpp-usage-body','—'));return;}
  const text=status(f.id),kind=kindOf(text);
  usageSec.append(el('h3','rpp-usage-title',f.title));
  const meta=el('div','rpp-usage-meta');meta.append(el('span','rpp-chip',f.group));
  const pill=el('span','rpp-state');pill.dataset.kind=kind;pill.append(el('span','',kind==='error'?'加载失败':text));meta.append(pill);
  usageSec.append(meta,el('p','rpp-usage-body',USAGE[f.id]??f.description));
  const err=el('p','rpp-usage-err',text.replace(/^加载失败：/,''));err.hidden=kind!=='error';usageSec.append(err);
}
function syncAsideIdle(){for(const{item,key}of kitems)item.classList.toggle('is-idle',!settings.get(KEY_OWNER[key]));
  for(const{item,key}of kitems){const s=item.querySelector('small');const f=featureOf(KEY_OWNER[key]);s.textContent=f.title+(settings.get(f.id)?'':' · 未开启');}}
function buildAside(){
  aside.replaceChildren();controls.forEach(c=>{if(aside.contains(c.wrap))controls.delete(c);});
  usageSec=el('section','rpp-sec rpp-sec-usage');aside.append(usageSec);
  const ks=el('section','rpp-sec');ks.title="点击“录制按键”后按下目标键位（按 Esc 取消），也可直接输入按键名或逐项恢复默认。";
  const kh=el('div','rpp-sec-head','快捷键设置');kh.append(el('span','n',String(SHORTCUTS.length)));ks.append(kh);kitems=[];
  for(const[key,label]of SHORTCUTS){
    const item=el('div','rpp-kitem'),lab=el('div','rpp-kitem-label');lab.append(el('b','',label),el('small'));
    const c=keyField(key);c.err=el('p','rpp-fielderr');item.append(lab,c.wrap,c.err);ks.append(item);kitems.push({item,key});
  }
  aside.append(ks);
  const ps=el('section','rpp-sec');ps.append(el('div','rpp-sec-head','可选参数'));
  for(const[cap,items]of PARAMS){
    const g=el('div','rpp-pgroup');g.append(el('p','rpp-pgroup-cap',cap));
    for(const[key,label]of items){
      const row=el('label','rpp-param');const initial=settings.value(key);row.append(el('span','',label));
      const input=el('input',typeof initial==='boolean'?'rpp-switch':'rpp-input');
      input.type=typeof initial==='boolean'?'checkbox':typeof initial==='number'?'number':'text';if(input.type==='checkbox')input.setAttribute('role','switch');input.setAttribute('aria-label',label);const numericLimits={splitLeadBeats:[0,1024,.25],splitFitPrecision:[.0001,10,.001],splitFitDensity:[16,4096,1],splitFitSubdivisions:[2,8,1]};if(numericLimits[key]){const[min,max,step]=numericLimits[key];input.min=String(min);input.max=String(max);input.step=String(step);}
      const err=el('p','rpp-fielderr');
      const sync=()=>{if(input.type==='checkbox')input.checked=settings.value(key);else input.value=settings.value(key);};sync();
      input.onchange=()=>{try{settings.setValue(key,input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value);input.removeAttribute('aria-invalid');err.textContent='';}
        catch(e){notify(e.message);input.setAttribute('aria-invalid','true');err.textContent=e.message;}sync();};
      row.append(input,err);g.append(row);
    }
    ps.append(g);
  }
  aside.append(ps);syncAsideIdle();
}
let confirmAction=null,confirmReturn=null;
function openConfirm(enabled){
  stopRecording();confirmReturn=document.activeElement;
  $('rpp-confirm-title').textContent=enabled?"确认开启 RPEN++ 全部可用功能？（不受当前筛选条件限制）":"确认关闭 RPEN++ 全部可用功能？（不受当前筛选条件限制）";
  $('rpp-confirm-desc').textContent=`将影响全部 ${AVAILABLE.length} 项可用功能。`;
  $('rpp-confirm-yes').textContent=enabled?'全部开启':'全部关闭';
  confirmAction=()=>{for(const f of AVAILABLE)settings.set(f.id,enabled);for(const id of rows.keys())updateRow(id);renderNav();updateCount();syncAsideIdle();updateConflicts();};
  $('rpp-confirm').hidden=false;$('rpp-confirm-no').focus();
}
function closeConfirm(run){const a=confirmAction;confirmAction=null;$('rpp-confirm').hidden=true;if(run)a?.();confirmReturn?.focus?.();}
$('rpp-confirm-no').onclick=()=>closeConfirm(false);
$('rpp-confirm-yes').onclick=()=>closeConfirm(true);
$('rpp-confirm').addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeConfirm(false);}
  if(e.key==='Tab'){const a=$('rpp-confirm-no'),b=$('rpp-confirm-yes');e.preventDefault();(document.activeElement===a?b:a).focus();}
});
$('rpp-confirm').addEventListener('pointerdown',e=>{if(e.target===e.currentTarget)closeConfirm(false);});
$('rpp-all-on').onclick=()=>openConfirm(true);
$('rpp-all-off').onclick=()=>openConfirm(false);
function closePanel(){stopRecording();closeConfirm(false);owned.close();}
function openPanel(){buildAside();renderNav();renderList();updateCount();search.focus();}
$('rpp-close').onclick=closePanel;const website=el('button','rpp-btn ghost','官网');website.type='button';website.onclick=()=>{closePanel();showWebsite(api);};$('rpp-close').before(website);
panel.addEventListener('keydown',e=>{if(e.key==='Escape'&&!recording&&$('rpp-confirm').hidden){e.preventDefault();closePanel();}});
search.oninput=renderList;
$('rpp-clear').onclick=()=>{search.value='';renderList();search.focus();};
let refreshing=false;const refresh=()=>{if(refreshing||!owned.isConnected)return;refreshing=true;queueMicrotask(()=>{refreshing=false;if(!owned.isConnected)return;for(const id of rows.keys())updateRow(id);renderNav();updateCount();syncAsideIdle();syncControls();});};const offSettings=settings.onChange(refresh),loaded=api.on('mod:loaded',refresh),unloaded=api.on('mod:unloaded',refresh);let disposed=false;const dispose=()=>{if(disposed)return;disposed=true;stopRecording();offSettings();loaded();unloaded();controls.clear();rows.clear();owned.remove();if(dialog===owned)dialog=null;};cleanupDialog=dispose;owned.addEventListener('close',dispose,{once:true});owned.addEventListener('cancel',e=>{if(recording){e.preventDefault();stopRecording();}else if(!$('rpp-confirm').hidden){e.preventDefault();closeConfirm(false);}});owned.showModal();openPanel();if(target?.key)focusBinding(target.key);};entry.onclick=classic.onclick=open;const offJump=api.on('mod:'+api.id+':settings:open',open);const command=api.commands.register({id:'settings',title:'功能与快捷键',run:open});return()=>{cleanupDialog();command();offJump();offState();observer.disconnect();document.removeEventListener('rpen-editor-skin-changed',syncEntry);entry.remove();classic.remove();classicSlot?.remove();style.remove();};}
