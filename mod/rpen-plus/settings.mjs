import{validateInputMapping}from'./input-mapping.mjs';
import{lineScrollOptions}from'./line-scroll-model.mjs';
import{parseStep}from'./edit-core.mjs';
export function validateValue(key,value,state){
 if(key==='judgeColor'&&!/^#[a-f0-9]{6}$/i.test(value))throw Error('颜色无效');
 const range={judgeLead:[1,10000],judgeOpacity:[0,100],judgeWidth:[1,500]}[key];
 if(range&&(!Number.isInteger(value)||value<range[0]||value>range[1]))throw Error('判定区域参数超出范围');
 if(!(key in DEFAULTS.values)||typeof value!==typeof DEFAULTS.values[key]||typeof value==='number'&&!Number.isFinite(value))throw Error('设置值类型无效');
 if(['holdLength','dechordStep'].includes(key))parseStep(value);
 if(key==='lobbyServer'){const url=new URL(value);if(url.username||url.password||url.search||url.hash||!((url.protocol==='https:')||(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw Error('大厅地址须为HTTPS或本机HTTP地址');}
 if(key==='minimapScale'&&(value<.05||value>.5))throw Error('缩略比例须为5%至50%');
 if(key==='lineScrollOptions'){if(value.length>4096)throw Error('卷轴参数过长');lineScrollOptions(JSON.parse(value));}
 if(key==='inputMapping')validateInputMapping(value);
 if(key==='lobbyEntryMode'&&!['floating','top'].includes(value))throw Error('大厅入口位置无效');
 if(key==='multiLinePanButton'&&!['left','middle','right'].includes(value))throw Error('多线平移鼠标键无效');
 if(key==='quickCurveMode'&&!['double-ctrl','latched'].includes(value))throw Error('快捷曲线形态无效');
 if(key==='rotationSamplingGrid'&&!['cartesian','polar'].includes(value))throw Error('旋转取样网格类型无效');
 if(['eventStickShortcut','eventCutShortcut','parentsShortcut','intersectionShortcut','bpmShortcut','freecamResetShortcut','dechordShortcut','splitShortcut','clipboardShortcut','mergeShortcut','immersiveShortcut','holdTailKey','holdHeadKey'].includes(key)){if(value.trim()===''||value.toUpperCase()==='NONE')return value;const parts=value.toUpperCase().split('&').map(p=>p.replace(/^(LEFT|RIGHT)(CTRL|ALT|SHIFT)$/,'$2')),main=parts.pop();if(parts.some(p=>!['CTRL','ALT','SHIFT'].includes(p))||new Set(parts).size!==parts.length||!/^([A-Z0-9]|F(?:[1-9]|1[0-2])|SPACE|ENTER|ESCAPE|ESC|TAB|DELETE|BACKSPACE|INSERT|HOME|END|PAGEUP|PAGEDOWN|(?:ARROW(?:UP|DOWN|LEFT|RIGHT))|(?:LEFT|RIGHT|UP|DOWN)ARROW|LEFTBRACKET|RIGHTBRACKET|MINUS|COMMA|PERIOD|SLASH|BACKSLASH|SEMICOLON|QUOTE|TILDE|EQUAL)$/.test(main))throw Error("快捷键格式无效，请使用单键或 Ctrl／Alt／Shift 组合键");}
 if(key==='divisionCount'&&(!Number.isSafeInteger(value)||value<0))throw Error('横线数量须为非负安全整数');
  const ranges={splitLeadBeats:[0,1024],splitFitPrecision:[0.0001,10],splitFitDensity:[16,4096],splitFitSubdivisions:[2,8],gridCount:[2,Number.MAX_SAFE_INTEGER],bpmMin:[40,120],bpmMax:[120,600],bpmMaxSeconds:[20,120],intersectionDecimals:[0,6],holdRrTailOffset:[4,512]};
 if(ranges[key]&&!(key==='gridCount'&&value===0)&&(value<ranges[key][0]||value>ranges[key][1]))throw Error("参数超出允许范围："+ranges[key].join('～'));
 if(['splitFitDensity','splitFitSubdivisions','intersectionDecimals','holdRrTailOffset'].includes(key)&&!Number.isInteger(value))throw Error('此参数必须是整数');
 if(key==='classicToolOrder'){const order=JSON.parse(value);if(!Array.isArray(order)||order.length>256||order.some(v=>typeof v!=='string'||v.length>200)||new Set(order).size!==order.length)throw Error('经典皮肤工具排布无效');}
 if(key==='buttonShortcutBindings'){const map=JSON.parse(value);if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).length>200||value.length>262144)throw Error('按钮快捷键配置无效或超过200项');}
 if(key==='batchShortcutBindings'){const map=JSON.parse(value);if(!map||typeof map!=='object'||Array.isArray(map)||Object.values(map).some(v=>typeof v!=='string'))throw Error('批量快捷键配置无效');}
 return value;
}
export const FEATURES=[
 ['multi-line-pan','编辑','多线整体平移','拖动多线编辑区空白处平移整组，支持左／中／右键，可居中或复位'],
 ['line-minimap','编辑','配置缩略图','RPE式配置卷轴：合并所选判定线，随播放滚动；可调背景遮罩、暗化及音符尺寸'],
 ['input-mapping','编辑','输入框映射','为数字与拍数输入配置按键替换，排除特殊层文本事件、普通文本与账号输入'],
 ['audio-beat-tool','编辑','音频补白/裁切','按可改参考BPM给歌曲头尾加减数拍，生成实际WAV；只改音频，负拍数执行前确认'],
 ['smooth-transitions','布局','更丝滑的切换','谱面库与谱面双向画面交接，侧栏与大厅渐显'],
 ['lobby','联机','联机大厅','在大厅创建谱面协作房间、分享邀请、申请加入和审批。建房会发送当前谱面，分享前可核对聊天房间。同步由 RPENext 处理。'],
 ['button-shortcuts','编辑','自定义快捷键','给按钮录制快捷键'],
 ['event-tool-shortcuts','编辑','事件工具快捷键','为黏合、切割事件配置快捷键，复用当前事件层的原生操作'],
 ['overall-shift','批量工具','整体位移','按判定线、起始拍、音符与事件组合筛选整体移拍；多选右键直接位移'],
 ['peak-suppression','预览','峰值压制','压低音乐与音效的过响峰值，工具栏按钮可切回原声对照'],
 ['ctrl-curve','编辑','快捷曲线生成','双Ctrl两点为默认；可切持续预览：Ctrl首点后放置键确认尾点，右键切中间类型，Z加密度、X递减'],
 ['batch-shortcuts','批量工具','批量编辑快捷键','为批量编辑列表中的每项操作配置快捷键，包括ToHold'],
 ['toolbar-swap','布局','上下工具栏换位','交换编辑区上下工具栏，RPE Classic布局优先'],
 ['mod-manager-ui','布局','模组管理界面增强',"在模组管理窗口支持搜索名称／作者／ID、按状态与来源筛选、按需展开源码，并支持检查外部模组市场更新"],
 ['preview-zoom','预览',"Shift＋滚轮预览缩放","在预览画面按住 Shift 滚动鼠标滚轮，按编辑器原生比例缩放视图"],
 ['new-chart','批量工具','新谱面初始化浮窗',"新建谱面时可填写名称、BPM、偏移、初始线数与音频／背景素材；各项均可留空"],
 ['rpe-compat','布局','RPE Classic · 经典编辑布局优化适配',"自定义经典皮肤右侧工具顺序，默认沿用当前优化排布；适配数字输入与原生风格入口"],
 ['direct-sampling','编辑','双击事件直接取样',"选中事件后左键双击进入预览取样（兼容 Ctrl＋双击）；预览内左键写 end、右键写 start（均吸附），旋转在第二参考点按左／右键写入"],
 ['numeric-selectors','编辑','数字选择输入',"在数字列表、设置拖条和多线单线宽度旁提供直接输入，支持数值或线号"],
 ['note-toggles','编辑','方向与真假横向按钮',"将音符属性面板中的方向（上方／下方）与真假下拉框替换为横向并排按钮"],
 ['freecam','预览','Freecam',"Ctrl＋左拖平移，Shift＋左拖绕原点旋转；点击复位还原视角"],
 ['clipboard','Esc与剪贴板','剪贴板快捷键',"使用自定义快捷键一键清空编辑器剪贴板"],
 ['tohold','批量工具','ToHold',"将所选音符批量转换为指定拍长的 Hold"],
 ['dechord','批量工具',"去双押","对所选同拍音符保留最左侧音符，其余按设定步长依次后移"],
 ['selection-green','编辑','选中音符变绿',"在编辑时间轴将已选中的音符高亮为绿色，可在参数中开启外框描边"],
 ['overlap-fan','编辑','近重叠音符错开',"在时间轴上自动错开近重叠的 Tap／Flick／Drag 显示与点选位置，Hold 保持原状"],
 ['custom-easing','编辑','自定义曲线与速度缓动',"在曲线音符生成与 speed 事件中支持自定义缓动曲线与区间截取"],
 ['easing-drag','编辑','拖动截取边界',"在事件缓动预览图上拖动左右边界，实时调整截取范围，松开完成"],
 ['time-zoom','预览','扩展播放倍速',"为播放倍速菜单增加 1/64～1/8 与 4～32 倍速；当前音频环境不支持时自动回退并提示"],
 ['parents','批量工具','批量绑定父线',"为多条子线批量指定父线或解除绑定，支持线号表达式筛选与循环引用检查"],
 ['grid-lines','编辑','扩展横/竖线限制',"解除 100／10000 横线数量上限；高密度网格按可见像素绘制"],
 ['original-rpe-export','批量工具','真实 RPE 导出','按原版 RPE 的结构整理「原 RPE · JSON／PEZ」导出'],
 ['rpe-preview','性能','RPE 式预览渲染（实验）','用 WebGL 绘制兼容的完整预览场景；默认关闭，开启后暂不使用 GPU 判定线加速'],
 ['gpu-preview','性能','GPU 判定线加速（实验）','在兼容的完整预览中合并连续同纹理判定线并在 GPU 染色；默认关闭，像素可能略有差异'],
 ['shader-warmup','性能','特效程序预热（实验）','完整预览暂停且空闲时，尝试准备即将用到的内置特效程序'],
 ['performance','性能',"素材库索引与缩略图加载","建立判定线贴图索引；素材库与贴图列表为超大静态 PNG 生成小图"],
 ['line-workbench','编辑','判定线高级编辑','启用后从原「判定线」入口打开可编辑工作台；分页大谱保留原入口'],
 ['storyboard-preview','性能','密集故事板预览加速','自动跳过无音符故事板的空绘制遍历，保持原生画幅和线号；兼容时优先于 GPU 判定线加速；RPE 式预览开启时暂不接管'],
 ['merge-shortcut','快捷键','多线合并快捷键',"在多线音符视图下按快捷键快速切换合并显示状态"],
 ['visibility','预览','显示控制',"在预览画面提供 Line Visible、Hide Unselected、Hide Note 三个显示切换按钮"],
 ['esc-preview','Esc与剪贴板',"Esc 编辑切回预览","在编辑界面按 Esc，以当前时间切回预览"],
 ['immersive','布局','沉浸模式入口','预览铺底，左侧音符/事件双列编辑，工具浮窗'],
 ['judge-comparison','预览','无理检测（实验性）','仅作风险提示，可能误报。对比 Phigros 普通模式估算与 Phira 触屏规则，检查屏幕可达性、判定保护和跨线抢判。'],
 ['event-cut','批量工具','事件截断','在数值事件内部右键，选择「事件截断」。截点吸附到横线，保留原缓动区间或自定义曲线，一次撤销。'],
 ['judge-area','预览','垂直判定区域','在判定前显示垂直于判定线的半透明区域，判定时消失。点击编辑器工具栏的竖框图标可快速开关。宽度 100% 与 Note 等宽。'],
 ['trace-recorder','批量工具','轨迹录制','在谱面工具中选择手绘轨迹或跟音乐录制。手绘按整条路径缓动，跟音乐保留移动速度和停顿。按每拍密度生成当前层的移动和可选旋转事件。'],
 ['format-paint','批量工具','事件格式刷','选源事件后点一次格式刷，点选或框选目标即按同类型替换，目标起始拍不变，按起拍顺序循环套用源时长、数值和曲线。按 Esc 退出。'],
 ['split','批量工具','一键拆线',"正常拆或绑线拆；绑线支持速度积分拟合与 Hold 倒置，精度等数值在可选参数中调整"],
 ['ab-buttons','预览','预览播放／编辑播放按钮',"提供“预览播放”与“编辑播放／停止”快捷按钮；RPE 经典皮肤或旧模组已提供时自动跳过"],
 ['intersection','批量工具','交点测量',"计算指定拍数下两条判定线的交点坐标，支持一键复制与保存记录"],
 ['bpm','批量工具','测速助手',"测量 BPM 和拍点偏移（offset），叠加打击音试听，确认后写入所选字段"],
 ['hold-decoration','预览','端点花饰',"在音符编辑区按快捷键放置 Hold 头／尾花饰，支持导出兼容 PEZ"],
 ['line-shortcut','快捷键','Ctrl＋数字选线',"按住 Ctrl 加数字键快速选线，兼容连续输入多位数字线号"],
 ['line-shortcut-edit','快捷键','选线后直接进入编辑',"在预览界面按 Ctrl＋数字选线后，自动切回该判定线的编辑视图"]
].map(([id,group,title,description])=>({id,group,title,description,default:id==='storyboard-preview'}));
export const DEFAULTS={version:1,features:Object.fromEntries(FEATURES.map(f=>[f.id,f.default])),values:{judgeLead:500,judgeWidth:100,judgeOpacity:20,judgeColor:'#62e8ba',traceCanvas:'preview',traceStraight:'Shift',multiLinePanButton:'left',lineScrollOptions:'{}',minimapScale:.15,inputMapping:'{"q":"6","w":"7"}',splitLeadBeats:4,splitFitPrecision:0.01,splitFitDensity:256,splitFitSubdivisions:2,classicToolOrder:'[]',quickCurveMode:'double-ctrl',lobbyServer:'https://lobby.concertor.uk',lobbyEntryMode:'floating',buttonShortcutBindings:'{}',eventStickShortcut:'',eventCutShortcut:'',rotationSamplingGrid:'cartesian',batchShortcutBindings:'{}',parentsShortcut:'',intersectionShortcut:'',bpmShortcut:'CTRL&SHIFT&B',holdLength:'1/4',freecamResetShortcut:'CTRL&ALT&R',dechordShortcut:'CTRL&ALT&D',dechordStep:'1/10000',splitShortcut:'CTRL&ALT&S',clipboardShortcut:'ALT&X',mergeShortcut:'CTRL&ALT&M',immersiveShortcut:'CTRL&ALT&F',divisionCount:0,gridCount:0,selectionOutline:false,zoom:500,playbackRate:1,bpmMin:60,bpmMax:400,bpmRound:true,bpmMaxSeconds:90,intersectionDecimals:3,holdTailKey:'CTRL&R',holdHeadKey:'SHIFT&R',holdRrTailOffset:64}};
export function loadSettings(raw){const result=structuredClone(DEFAULTS);if(raw&&typeof raw==='object'){if(raw.legacyTools&&typeof raw.legacyTools==='object'&&!Array.isArray(raw.legacyTools))result.legacyTools=structuredClone(raw.legacyTools);for(const f of FEATURES)if(typeof raw.features?.[f.id]==='boolean')result.features[f.id]=raw.features[f.id];for(const k of Object.keys(result.values)){const old=raw.values?.[k],v=k==='bpmMaxSeconds'&&typeof old==='number'&&old>120&&old<=180?120:old;if(typeof v===typeof result.values[k]){try{if(!(k==='traceCanvas'&&['preview','standalone'].includes(v)||k==='traceStraight'&&['Shift','Ctrl','Alt'].includes(v)))validateValue(k,v,result);result.values[k]=v;}catch{}}}}return result;}
export function createSettings(api){const state=loadSettings(api.storage.read({})),listeners=new Set();return{state,get:id=>state.features[id]===true,value:key=>state.values[key],set(id,value){if(!FEATURES.some(f=>f.id===id)||typeof value!=='boolean')throw Error('未知功能设置');state.features[id]=value;api.storage.write(state);for(const fn of listeners)fn(id);},setValue(key,value){if(key==='traceCanvas'&&['preview','standalone'].includes(value)||key==='traceStraight'&&['Shift','Ctrl','Alt'].includes(value)){api.storage.write({...state,values:{...state.values,[key]:value}});state.values[key]=value;for(const fn of listeners)fn(key);return;}validateValue(key,value,state);api.storage.write({...state,values:{...state.values,[key]:value}});state.values[key]=value;for(const fn of listeners)fn(key);},onChange(fn){listeners.add(fn);return()=>listeners.delete(fn);}};}
