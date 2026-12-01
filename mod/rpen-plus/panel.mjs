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
  split: "选中音符后通过时间轴右键菜单或快捷键打开“拆线”，按正常下落或绑线方式拆分到新建或已有判定线。",
  'ab-buttons': "在顶部工具栏使用“预览播放”与“编辑播放／停止”按钮快速切换播放状态（RPE 经典皮肤或旧模组已提供时自动跳过）。",
  intersection: "在谱面工具面板打开“交点测量”，输入拍数并选择两条判定线以计算、复制或保存交点坐标。",
  bpm: "点击“测 BPM”或按 Ctrl+Shift+B 分析当前谱面音频，在候选值中确认后再写入 BPM。",
  'hold-decoration': "将鼠标移至音符编辑区，按下方设置的头部／尾部快捷键放置 Hold 端点花饰，在导出窗口勾选“RR 可读端点花饰”即可生成适配文件。",
  'line-shortcut': "按住 Ctrl 加数字键快速切换判定线，连续输入多位数字时保留编辑器原生选线行为。",
  'line-shortcut-edit': "需先开启“Ctrl＋数字选线”；在预览界面按 Ctrl＋数字选线后自动切回该判定线的编辑视图。",
};
const CSS=".rpp-panel{\n  --bg0:#0b0b0d; --bg1:#101013; --bg2:#16161a; --bg3:#1d1d22; --bg-in:#0d0d10; --bg-hover:#111114; --bg-cur:#141418;\n  --ln:#222227; --ln2:#303036; --ln3:#46464e;\n  --t1:#ececef; --t2:#a3a3ac; --t3:#6d6d76;\n  --g:#00FF00; --g10:rgb(0 255 0/.08); --g24:rgb(0 255 0/.24);\n  --red:#ff5d5d; --red-t:#ff9a9a; --red10:rgb(255 93 93/.09); --red35:rgb(255 93 93/.35);\n  --amb:#e3b04b; --amb10:rgb(227 176 75/.09); --amb35:rgb(227 176 75/.35);\n  --r1:4px; --r2:6px; --r3:10px;\n  --h:30px;\n  --mono:\"Cascadia Mono\",\"JetBrains Mono\",Consolas,monospace;\n  --ease:.12s ease-out;\n  container:rpp/inline-size;\n  box-sizing:border-box;\n  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);\n  width:min(1680px,96%);height:min(980px,92%);\n  display:flex;flex-direction:column;overflow:hidden;\n  background:var(--bg0);color:var(--t1);\n  border:1px solid var(--ln2);border-radius:var(--r3);\n  box-shadow:0 24px 64px rgb(0 0 0/.55);\n  font:13px/1.5 \"Microsoft YaHei UI\",\"Microsoft YaHei\",\"Segoe UI\",sans-serif;\n}\n.rpp-panel[hidden]{display:none}\n.rpp-panel *,.rpp-panel *::before,.rpp-panel *::after{box-sizing:border-box}\n.rpp-panel :focus{outline:none}\n.rpp-panel :focus-visible{outline:2px solid var(--g);outline-offset:2px}\n.rpp-panel{scrollbar-color:#38383f transparent;scrollbar-width:thin}\n\n\n.rpp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:var(--h);padding:0 12px;border-radius:var(--r2);\n  background:var(--bg2);color:var(--t1);border:1px solid var(--ln2);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;\n  transition:background-color var(--ease),border-color var(--ease),color var(--ease)}\n.rpp-btn:hover{background:var(--bg3);border-color:var(--ln3)}\n.rpp-btn:active{background:#232328}\n.rpp-btn:disabled{opacity:.38;cursor:not-allowed;background:var(--bg2);border-color:var(--ln2)}\n.rpp-btn.ghost{background:transparent;border-color:transparent;color:var(--t2)}\n.rpp-btn.ghost:hover{background:var(--bg2);color:var(--t1);border-color:var(--ln2)}\n.rpp-btn.accent{background:var(--g);border-color:var(--g);color:#030303;font-weight:600}\n.rpp-btn.accent:hover{background:#5cff5c;border-color:#5cff5c}\n.rpp-btn.icon{width:var(--h);padding:0;color:var(--t2)}\n.rpp-btn.icon:hover:not(:disabled){color:var(--t1)}\n.rpp-btn[aria-pressed=true]{border-color:var(--g);color:var(--g);background:var(--g10)}\n.rpp-btn svg{width:14px;height:14px;flex:none}\n\n.rpp-input{height:var(--h);min-width:0;padding:0 9px;border-radius:var(--r2);background:var(--bg-in);color:var(--t1);\n  border:1px solid var(--ln2);font:inherit;font-size:13px;transition:border-color var(--ease)}\n.rpp-input::placeholder{color:var(--t3)}\n.rpp-input:hover{border-color:var(--ln3)}\n.rpp-input:focus{border-color:var(--g)}\n.rpp-input:focus-visible{outline:none}\n.rpp-input[aria-invalid=true]{border-color:var(--red)}\n.rpp-input:disabled{opacity:.4}\n.rpp-input[type=number]{font-family:var(--mono);font-size:12px;text-align:right}\n\n.rpp-switch{appearance:none;margin:0;flex:none;width:34px;height:18px;border-radius:9px;position:relative;cursor:pointer;\n  background:#25252a;border:1px solid #3a3a41;transition:background-color var(--ease),border-color var(--ease)}\n.rpp-switch::after{content:\"\";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#8a8a93;transition:transform var(--ease),background-color var(--ease)}\n.rpp-switch:hover{border-color:var(--ln3)}\n.rpp-switch:checked{background:var(--g);border-color:var(--g)}\n.rpp-switch:checked::after{transform:translateX(16px);background:#050505}\n.rpp-switch:disabled{opacity:.38;cursor:not-allowed}\n\n\n.rpp-head{flex:none;position:relative;z-index:6;display:flex;align-items:center;gap:12px;min-height:56px;padding:0 14px 0 20px;\n  background:var(--bg1);border-bottom:1px solid var(--ln)}\n.rpp-brand{display:flex;align-items:baseline;gap:10px;flex:none}\n.rpp-brand h2{margin:0;font:700 19px/1 \"Segoe UI\",\"Microsoft YaHei UI\",sans-serif;letter-spacing:.03em;color:var(--g)}\n.rpp-brand span{color:var(--t3);font-size:12px}\n.rpp-search{position:relative;flex:0 1 460px;min-width:0;margin-left:20px}\n.rpp-search .rpp-input{width:100%;padding-left:30px;padding-right:28px}\n.rpp-search>svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);width:14px;height:14px;color:var(--t3);pointer-events:none}\n.rpp-search .rpp-clear{position:absolute;right:3px;top:3px;height:24px;width:24px}\n.rpp-search .rpp-clear[hidden]{display:none}\n.rpp-head-actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex:none}\n.rpp-count{color:var(--t3);font-size:12px;font-variant-numeric:tabular-nums;margin-right:6px;white-space:nowrap}\n.rpp-count b{color:var(--t1);font-weight:600}\n.rpp-vsep{width:1px;height:20px;background:var(--ln2);margin:0 2px}\n\n\n.rpp-main{flex:1;min-height:0;display:grid;grid-template-columns:200px minmax(0,1fr)}\n.rpp-nav{min-height:0;overflow:auto;padding:12px 8px;background:var(--bg1);border-right:1px solid var(--ln)}\n.rpp-nav-label{padding:0 10px 6px;color:var(--t3);font-size:11px;letter-spacing:.08em}\n.rpp-cat{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;height:32px;padding:0 10px;margin:1px 0;\n  border:0;border-radius:var(--r2);background:transparent;color:var(--t2);font:inherit;font-size:13px;text-align:left;cursor:pointer;\n  transition:background-color var(--ease),color var(--ease)}\n.rpp-cat:hover{background:var(--bg2);color:var(--t1)}\n.rpp-cat[aria-current=true]{background:var(--bg3);color:var(--t1)}\n.rpp-cat[aria-current=true]::before{content:\"\";position:absolute;left:0;top:8px;bottom:8px;width:2px;border-radius:1px;background:var(--g)}\n.rpp-cat .n{font-size:11px;color:var(--t3);font-variant-numeric:tabular-nums}\n.rpp-cat .n i{font-style:normal;color:var(--t2)}\n\n.rpp-content{min-width:0;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 392px}\n.rpp-listwrap{min-width:0;min-height:0;display:flex;flex-direction:column}\n.rpp-conflict{flex:none;display:flex;gap:10px;align-items:flex-start;margin:0;padding:9px 16px;border-bottom:1px solid var(--amb35);background:var(--amb10);color:#f0d9a6;font-size:12.5px}\n.rpp-conflict[hidden]{display:none}\n.rpp-conflict svg{flex:none;width:14px;height:14px;margin-top:2px;color:var(--amb)}\n.rpp-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}\n.rpp-group{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;height:32px;margin:0;padding:0 16px;\n  background:var(--bg0);border-bottom:1px solid var(--ln);color:var(--t3);font-size:12px;font-weight:600;letter-spacing:.06em}\n.rpp-group .n{font-weight:400;font-variant-numeric:tabular-nums}\n\n\n.rpp-row{position:relative;display:grid;grid-template-columns:34px minmax(0,1fr) auto 150px;grid-template-areas:\"sw text keys state\";\n  align-items:center;gap:6px 14px;min-height:56px;padding:9px 16px 9px 18px;border-bottom:1px solid var(--ln)}\n.rpp-row:hover{background:var(--bg-hover)}\n.rpp-row.is-current{background:var(--bg-cur)}\n.rpp-row.is-current::before{content:\"\";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--ln3)}\n.rpp-row[data-kind=error]::before{content:\"\";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--red)}\n.rpp-row>.rpp-switch{grid-area:sw}\n.rpp-row-text{grid-area:text;min-width:0}\n.rpp-row-title{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:14px;font-weight:600;color:var(--t1);cursor:pointer}\n.rpp-row-desc{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;margin-top:1px;font-size:12px;color:var(--t2)}\n.rpp-row-usage{display:none;margin-top:4px;font-size:12.5px;line-height:1.7;color:var(--t2)}\n.rpp-row-keys{grid-area:keys;display:flex;flex-direction:column;gap:6px;align-items:flex-end}\n.rpp-row-state{grid-area:state;min-width:0;display:flex;justify-content:flex-end}\n\n\n.rpp-state{display:inline-flex;align-items:center;gap:6px;max-width:100%;height:22px;padding:0 8px;border-radius:var(--r1);\n  border:1px solid transparent;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.rpp-state::before{content:\"\";flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}\n.rpp-state>span{overflow:hidden;text-overflow:ellipsis}\n.rpp-state[data-kind=on]{color:var(--t1)}\n.rpp-state[data-kind=on]::before{background:var(--g)}\n.rpp-state[data-kind=off]{color:var(--t3)}\n.rpp-state[data-kind=off]::before{background:#4a4a52}\n.rpp-state[data-kind=legacy]{color:var(--t2);border:1px dashed var(--ln3)}\n.rpp-state[data-kind=legacy]::before{background:transparent;border:1px solid var(--t2);width:5px;height:5px}\n.rpp-state[data-kind=error]{color:var(--red-t);background:var(--red10);border-color:var(--red35)}\n.rpp-state[data-kind=error]::before{background:var(--red)}\n.rpp-state[data-kind=dep]{color:#efcf8c;background:var(--amb10);border-color:var(--amb35)}\n.rpp-state[data-kind=dep]::before{background:var(--amb)}\n\n\n.rpp-key{display:flex;align-items:center;gap:4px}\n.rpp-key-cap{font-size:11px;color:var(--t3);margin-right:4px;white-space:nowrap}\n.rpp-key .rpp-input{width:136px;font-family:var(--mono);font-size:12px}\n.rpp-key.is-rec .rpp-input{border-color:var(--g);color:var(--g);background:var(--g10)}\n.rpp-key.is-rec .rpp-input::placeholder{color:var(--g)}\n\n\n.rpp-aside{min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;background:#0d0d10;border-left:1px solid var(--ln)}\n.rpp-sec{padding:16px 18px 18px;border-bottom:1px solid var(--ln)}\n.rpp-sec-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 12px;color:var(--t3);font-size:11px;font-weight:600;letter-spacing:.08em}\n.rpp-sec-head .n{font-weight:400}\n.rpp-usage-title{margin:0;font-size:15px;font-weight:600;color:var(--t1)}\n.rpp-usage-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 10px}\n.rpp-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--r1);background:var(--bg2);border:1px solid var(--ln2);color:var(--t2);font-size:12px}\n.rpp-usage-body{margin:0;color:var(--t2);font-size:13px;line-height:1.75}\n.rpp-usage-err{margin:10px 0 0;padding:8px 10px;border-radius:var(--r2);background:var(--red10);border:1px solid var(--red35);color:var(--red-t);font-size:12px;overflow-wrap:anywhere}\n.rpp-usage-err[hidden]{display:none}\n\n.rpp-kitem{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 10px;padding:7px 0}\n.rpp-kitem+.rpp-kitem{border-top:1px solid var(--ln)}\n.rpp-kitem-label{min-width:0}\n.rpp-kitem-label b{display:block;font-weight:400;font-size:13px;color:var(--t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.rpp-kitem-label small{display:block;font-size:11px;color:var(--t3)}\n.rpp-kitem.is-idle .rpp-kitem-label b{color:var(--t2)}\n.rpp-fielderr{grid-column:1/-1;margin:0;color:var(--red-t);font-size:12px}\n.rpp-fielderr:empty{display:none}\n\n.rpp-pgroup+.rpp-pgroup{margin-top:14px}\n.rpp-pgroup-cap{margin:0 0 4px;color:var(--t3);font-size:11px}\n.rpp-param{display:grid;grid-template-columns:minmax(0,1fr) 112px;align-items:center;gap:4px 10px;min-height:36px}\n.rpp-param>span{font-size:13px;color:var(--t1)}\n.rpp-param .rpp-input{width:100%}\n.rpp-param .rpp-switch{justify-self:end}\n\n\n.rpp-empty{display:grid;place-items:center;gap:10px;padding:64px 16px;color:var(--t3);text-align:center}\n\n\n.rpp-rec-hint{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:8;display:flex;align-items:center;gap:10px;\n  height:34px;padding:0 14px;border-radius:17px;background:#0b0b0d;border:1px solid var(--g);color:var(--t1);font-size:12.5px;white-space:nowrap;\n  box-shadow:0 8px 24px rgb(0 0 0/.5)}\n.rpp-rec-hint[hidden]{display:none}\n.rpp-rec-hint::before{content:\"\";width:8px;height:8px;border-radius:50%;background:var(--g)}\n.rpp-rec-hint kbd{font:12px var(--mono);color:var(--g)}\n\n\n.rpp-confirm-layer{position:absolute;inset:0;z-index:20;display:grid;place-items:center;background:rgb(0 0 0/.55)}\n.rpp-confirm-layer[hidden]{display:none}\n.rpp-confirm{width:min(440px,calc(100% - 32px));padding:20px 20px 16px;border-radius:var(--r3);background:var(--bg1);border:1px solid var(--ln2);box-shadow:0 16px 48px rgb(0 0 0/.6)}\n.rpp-confirm h3{margin:0 0 6px;font-size:15px;font-weight:600}\n.rpp-confirm p{margin:0;color:var(--t2);font-size:13px}\n.rpp-confirm-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}\n\n\n.rpp-classic-entry{position:relative;isolation:isolate;width:100%;height:100%;min-width:0;min-height:0;padding:0;margin:0;border:0;border-radius:0;box-shadow:none;\n  background:transparent;color:#fff;font:calc(30px * var(--rc-s)) var(--rpen-font-family);letter-spacing:normal;cursor:pointer}\n.rpp-classic-entry:hover{background:transparent}\n.rpp-classic-entry:focus-visible{outline:2px solid #00FF00;outline-offset:2px}\n.rpp-classic-entry[hidden]{display:none}\n\n\n@container rpp (max-width:1280px){\n  .rpp-content{display:block;overflow:auto;overscroll-behavior:contain}\n  .rpp-listwrap{display:block}\n  .rpp-list{overflow:visible}\n  .rpp-group{position:static}\n  .rpp-aside{overflow:visible;border-left:0;border-top:1px solid var(--ln2);display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr))}\n  .rpp-aside .rpp-sec{border-right:1px solid var(--ln)}\n  .rpp-sec-usage{display:none}\n  .rpp-row.is-current .rpp-row-desc{display:none}\n  .rpp-row.is-current .rpp-row-usage{display:block}\n}\n@container rpp (max-width:880px){\n  .rpp-head{flex-wrap:wrap;padding:10px 12px;row-gap:10px}\n  .rpp-search{order:3;flex:1 1 100%;margin-left:0}\n  .rpp-main{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}\n  .rpp-nav{display:flex;flex-wrap:wrap;gap:4px;padding:8px 10px;overflow:visible;border-right:0;border-bottom:1px solid var(--ln)}\n  .rpp-nav-label{display:none}\n  .rpp-cat{width:auto;height:28px;margin:0;gap:8px}\n  .rpp-cat[aria-current=true]::before{left:10px;right:10px;top:auto;bottom:0;width:auto;height:2px}\n  .rpp-row{grid-template-columns:34px minmax(0,1fr) auto;grid-template-areas:\"sw text state\" \". keys keys\"}\n  .rpp-row-keys{align-items:flex-start}\n  .rpp-row-keys:empty{display:none}\n  .rpp-aside{grid-template-columns:minmax(0,1fr)}\n}\n@container rpp (max-width:560px){\n  .rpp-brand span,.rpp-count{display:none}\n  .rpp-btn{padding:0 9px}\n  .rpp-row-state{max-width:120px}\n  .rpp-key .rpp-input{width:112px}\n}\n@media (prefers-reduced-motion:reduce){\n  .rpp-panel *,.rpp-panel *::before,.rpp-panel *::after{transition:none!important}\n}\n\ndialog.rpp-panel{position:fixed;inset:0;margin:auto;transform:none;width:min(1680px,96vw);height:min(980px,92vh);max-width:96vw;max-height:92vh;padding:0;display:none}dialog.rpp-panel[open]{display:flex}.rpp-panel::backdrop{background:#000b}.rpp-panel button,.rpp-panel input,.rpp-panel select{box-shadow:none}.rpp-classic-entry{position:fixed;z-index:200}.rpp-panel h2,.rpp-panel h3,.rpp-panel p{font-family:inherit}.rpp-panel .rpp-head{margin:0}.rpp-panel [hidden]{display:none!important}";
const HTML="      <header class=\"rpp-head\">\n        <div class=\"rpp-brand\"><h2 id=\"rpp-title\">RPEN++</h2><span>功能与快捷键</span></div>\n        <div class=\"rpp-search\">\n          <svg viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"><circle cx=\"7\" cy=\"7\" r=\"4.8\"/><path d=\"m10.6 10.6 3.6 3.6\"/></svg>\n          <input class=\"rpp-input\" id=\"rpp-search\" type=\"search\" placeholder=\"搜索功能名称、说明或分类…\" aria-label=\"搜索 RPEN++ 功能\">\n          <button type=\"button\" class=\"rpp-btn ghost icon rpp-clear\" id=\"rpp-clear\" aria-label=\"清除搜索\" hidden>\n            <svg viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"><path d=\"m4 4 8 8M12 4l-8 8\"/></svg></button>\n        </div>\n        <div class=\"rpp-head-actions\">\n          <span class=\"rpp-count\" id=\"rpp-count\" aria-live=\"polite\"></span>\n          <button type=\"button\" class=\"rpp-btn\" id=\"rpp-all-on\">全部开启</button>\n          <button type=\"button\" class=\"rpp-btn\" id=\"rpp-all-off\">全部关闭</button>\n          <span class=\"rpp-vsep\"></span>\n          <button type=\"button\" class=\"rpp-btn ghost\" id=\"rpp-close\">关闭</button>\n        </div>\n      </header>\n\n      <div class=\"rpp-main\">\n        <nav class=\"rpp-nav\" id=\"rpp-nav\" aria-label=\"功能分类\"></nav>\n        <div class=\"rpp-content\">\n          <div class=\"rpp-listwrap\">\n            <p class=\"rpp-conflict\" id=\"rpp-conflict\" aria-live=\"polite\" hidden></p>\n            <div class=\"rpp-list\" id=\"rpp-list\"></div>\n          </div>\n          <aside class=\"rpp-aside\" id=\"rpp-aside\" aria-label=\"用法、快捷键与参数\"></aside>\n        </div>\n      </div>\n\n      <div class=\"rpp-rec-hint\" id=\"rpp-rec-hint\" role=\"status\" hidden></div>\n      <div class=\"rpp-confirm-layer\" id=\"rpp-confirm\" hidden>\n        <div class=\"rpp-confirm\" role=\"alertdialog\" aria-modal=\"true\" aria-labelledby=\"rpp-confirm-title\" aria-describedby=\"rpp-confirm-desc\">\n          <h3 id=\"rpp-confirm-title\"></h3>\n          <p id=\"rpp-confirm-desc\"></p>\n          <div class=\"rpp-confirm-actions\">\n            <button type=\"button\" class=\"rpp-btn\" id=\"rpp-confirm-no\">取消</button>\n            <button type=\"button\" class=\"rpp-btn accent\" id=\"rpp-confirm-yes\"></button>\n          </div>\n        </div>\n      </div>\n";
export function installPanel(api,settings,status){const style=api.style(isolatePanelStyle(CSS)),entry=document.createElement('button'),classic=document.createElement('button');entry.textContent=classic.textContent='RPEN++';const mark=document.createElement('img');mark.src=api.package.url('assets/rpen-plus.svg','image/svg+xml');mark.alt='';mark.style.cssText='width:20px;height:20px;vertical-align:middle;margin-right:5px';entry.prepend(mark);entry.dataset.rpenPlus='settings-entry';classic.dataset.rpenPlus='classic-settings-entry';classic.className='rpp-classic-entry';for(const n of[entry,classic]){n.type='button';n.dataset.modInteractive='true';n.title='RPEN++ 功能与快捷键';}api.mount(entry,document.querySelector('#settings')?.parentElement??document.querySelector('header')??document.body);api.mount(classic);let dialog=null,cleanupDialog=()=>{};let classicSlot=null;const syncEntry=()=>{const enabled=isRpeClassic(api),home=document.querySelector('#rpe-classic-home');classic.hidden=!enabled||!home;if(enabled&&home){if(!classicSlot||classicSlot.parentNode!==home){classicSlot?.remove();classicSlot=document.createElement('div');classicSlot.className='rc-slot rc-positioned rc-home-slot';classicSlot.dataset.rcPage='1';classicSlot.style.cssText='--rc-x:22.6;--rc-y:518.8;--rc-w:250;--rc-h:100;';home.append(classicSlot);classicSlot.append(classic);classic.style.cssText='position:relative!important;isolation:isolate!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;padding:0!important;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;color:#fff!important;font:calc(30px * var(--rc-s)) var(--rpen-font-family)!important;letter-spacing:normal!important;text-shadow:none!important;';;}classicSlot.hidden=home.dataset.page!=='1';}else{classicSlot?.remove();classicSlot=null;document.body.append(classic);}};const observer=new MutationObserver(syncEntry);observer.observe(document.documentElement,{attributes:true,subtree:true,attributeFilter:['data-editor-skin','data-page']});document.addEventListener('rpen-editor-skin-changed',syncEntry);const offState=api.on('editor:state',syncEntry);syncEntry();const open=(target)=>{cleanupDialog();const owned=document.createElement('dialog');dialog=owned;owned.className='rpp-panel';owned.dataset.modInteractive='true';owned.setAttribute('aria-labelledby','rpp-title');owned.innerHTML=HTML;document.body.append(owned);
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
