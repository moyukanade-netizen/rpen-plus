// Keep the host's skin tokens live, while isolating layout from its global dialog rules.
export function isolatePanelStyle(source = PANEL_CSS) {
  const sheet = new CSSStyleSheet();
  // CSSOM splits var()-based shorthands into empty longhands when rewritten.
  // Mark our flat, scoped declarations before parsing, keeping shorthands intact.
  sheet.replaceSync(source.replace(/([^;{}]+)(?=[;}])/g, (part) =>
    part.includes(':') && !/!important\s*$/.test(part) ? part + '!important' : part));
  const serialize = rules => [...rules].map(rule => {
    if (rule.type === 1) {
      const selectors = rule.selectorText.split(',').map(selector => {
        const s = selector.trim();
        if (s.startsWith('.rpp-panel')) return 'dialog' + s;
        if (s.startsWith('dialog.rpp-panel') || s.startsWith('.rpp-classic-entry')) return s;
        return 'dialog.rpp-panel ' + s;
      }).join(',');
      return selectors+'{'+rule.style.cssText+'}';
    }
    if (rule.cssRules) return rule.cssText.slice(0,rule.cssText.indexOf('{'))+'{'+serialize(rule.cssRules)+'}';
    return rule.cssText;
  }).join('\n');
  return serialize(sheet.cssRules) + (source === PANEL_CSS ? skinRules() : '');
}

const PANEL_CSS = `
.rpp-panel{
  --bg0:var(--rpen-surface,#303030); --bg1:var(--rpen-surface-alt,#282828);
  --bg2:var(--rpen-button,var(--rpen-elevated,#383838)); --bg3:var(--rpen-hover,#454545);
  --bg-in:var(--rpen-input,#242424); --bg-hover:var(--rpen-hover,#393939);
  --bg-cur:var(--rpen-selected,#4d4632);
  --ln2:var(--rpen-border,var(--line,#555)); --ln:color-mix(in srgb,var(--ln2) 60%,var(--bg0));
  --ln3:color-mix(in srgb,var(--ln2) 56%,var(--t1));
  --t1:var(--rpen-text,#f0f0f0); --t3:color-mix(in srgb,var(--rpen-muted,var(--muted,#aaa)) 72%,var(--t1));
  --t2:color-mix(in srgb,var(--t1) 56%,var(--t3));
  --g:var(--rpen-accent-text,var(--rpen-accent,var(--accent,#ffdc70)));
  --g10:var(--bg-cur); --g24:var(--rpen-selected-border,var(--g));
  --red:var(--rpen-error,#ff9696); --red-t:color-mix(in srgb,var(--red) 75%,var(--t1));
  --red10:color-mix(in srgb,var(--red) 9%,var(--bg0)); --red35:color-mix(in srgb,var(--red) 40%,var(--bg0));
  --amb:var(--rpen-warning,#e3b04b); --amb10:color-mix(in srgb,var(--amb) 9%,var(--bg0)); --amb35:color-mix(in srgb,var(--amb) 40%,var(--bg0));
  --r1:var(--rpen-radius-control,4px); --r2:var(--rpen-radius-control,6px); --r3:var(--rpen-radius-panel,10px);
  --h:32px;
  --mono:"Cascadia Mono","JetBrains Mono",Consolas,monospace;
  --ease:.12s ease-out;
  container:rpp/inline-size;
  box-sizing:border-box;
  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  width:min(1680px,96%);height:min(980px,92%);
  display:flex;flex-direction:column;overflow:hidden;
  background:var(--bg0);color:var(--t1);
  border:1px solid var(--ln2);border-radius:var(--r3);
  box-shadow:0 24px 64px rgb(0 0 0/.55);
  font:13px/1.5 var(--rpen-font-family,"Microsoft YaHei UI",sans-serif);
}
.rpp-panel[hidden]{display:none}
.rpp-panel *,.rpp-panel *::before,.rpp-panel *::after{box-sizing:border-box}
.rpp-panel :focus{outline:none}
.rpp-panel :focus-visible{outline:2px solid var(--g);outline-offset:2px}
.rpp-panel{scrollbar-color:var(--ln3) transparent;scrollbar-width:thin}


.rpp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:var(--h);padding:0 12px;border-radius:var(--r2);
  background:var(--bg2);color:var(--t1);border:1px solid var(--ln2);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;
  transition:background-color var(--ease),border-color var(--ease),color var(--ease)}
.rpp-btn:hover{background:var(--bg3);border-color:var(--ln3)}
.rpp-btn:active{background:var(--bg-cur)}
.rpp-btn:disabled{opacity:.38;cursor:not-allowed;background:var(--bg2);border-color:var(--ln2)}
.rpp-btn.ghost{background:transparent;border-color:transparent;color:var(--t2)}
.rpp-btn.ghost:hover{background:var(--bg2);color:var(--t1);border-color:var(--ln2)}
.rpp-btn.accent{background:var(--bg-cur);border-color:var(--g24);color:var(--g);font-weight:600}
.rpp-btn.accent:hover{background:var(--bg3);border-color:var(--g)}
.rpp-btn.icon{width:var(--h);padding:0;color:var(--t2)}
.rpp-btn.icon:hover:not(:disabled){color:var(--t1)}
.rpp-btn[aria-pressed=true]{border-color:var(--g);color:var(--g);background:var(--g10)}
.rpp-btn svg{width:14px;height:14px;flex:none}

.rpp-input{height:var(--h);min-width:0;padding:0 9px;border-radius:var(--r2);background:var(--bg-in);color:var(--t1);
  border:1px solid var(--ln2);font:inherit;font-size:13px;transition:border-color var(--ease)}
.rpp-input::placeholder{color:var(--t3)}
.rpp-input:hover{border-color:var(--ln3)}
.rpp-input:focus{border-color:var(--g)}
.rpp-input:focus-visible{outline:none}
.rpp-input[aria-invalid=true]{border-color:var(--red)}
.rpp-input:disabled{opacity:.4}
.rpp-input[type=number]{font-family:var(--mono);font-size:12px;text-align:right}

.rpp-switch{appearance:none;margin:0;flex:none;width:34px;height:18px;border-radius:9px;position:relative;cursor:pointer;
  background:var(--bg-in);border:1px solid var(--ln3);transition:background-color var(--ease),border-color var(--ease)}
.rpp-switch::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:var(--t3);transition:transform var(--ease),background-color var(--ease)}
.rpp-switch:hover{border-color:var(--ln3)}
.rpp-switch:checked{background:var(--g);border-color:var(--g)}
.rpp-switch:checked::after{transform:translateX(16px);background:var(--bg0)}
.rpp-switch:disabled{opacity:.38;cursor:not-allowed}


.rpp-head{flex:none;position:relative;z-index:6;display:flex;align-items:center;gap:12px;min-height:64px;padding:10px 18px 10px 20px;
  background:var(--bg1);border-bottom:1px solid var(--ln)}
.rpp-brand{display:flex;align-items:baseline;gap:10px;flex:none}
.rpp-brand h2{margin:0;font:700 19px/1 var(--rpen-font-family,"Segoe UI",sans-serif);letter-spacing:.03em;color:var(--g)}
.rpp-brand span{color:var(--t3);font-size:12px}
.rpp-search{position:relative;flex:0 1 460px;min-width:0;margin-left:20px}
.rpp-search .rpp-input{width:100%;padding-left:30px;padding-right:28px}
.rpp-search>svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);width:14px;height:14px;color:var(--t3);pointer-events:none}
.rpp-search .rpp-clear{position:absolute;right:4px;top:4px;height:24px;width:24px}
.rpp-search .rpp-clear[hidden]{display:none}
.rpp-head-actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex:none}
.rpp-count{color:var(--t3);font-size:12px;font-variant-numeric:tabular-nums;margin-right:6px;white-space:nowrap}
.rpp-count b{color:var(--t1);font-weight:600}
.rpp-vsep{width:1px;height:20px;background:var(--ln2);margin:0 2px}


.rpp-main{flex:1;min-height:0;display:grid;grid-template-columns:clamp(158px,14cqw,210px) minmax(0,1fr)}
.rpp-nav{min-height:0;overflow:auto;padding:12px 8px;background:var(--bg1);border-right:1px solid var(--ln)}
.rpp-nav-label{padding:0 10px 6px;color:var(--t3);font-size:12px;letter-spacing:.08em}
.rpp-cat{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;height:36px;padding:0 10px;margin:2px 0;
  border:0;border-radius:var(--r2);background:transparent;color:var(--t2);font:inherit;font-size:13px;text-align:left;cursor:pointer;
  transition:background-color var(--ease),color var(--ease)}
.rpp-cat:hover{background:var(--bg2);color:var(--t1)}
.rpp-cat[aria-current=true]{background:var(--bg-cur);color:var(--g);box-shadow:inset 0 0 0 1px var(--g24)}
.rpp-cat .n{font-size:12px;color:var(--t3);font-variant-numeric:tabular-nums}
.rpp-cat .n i{font-style:normal;color:var(--t2)}

.rpp-content{min-width:0;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) clamp(342px,29cqw,400px)}
.rpp-listwrap{min-width:0;min-height:0;display:flex;flex-direction:column}
.rpp-conflict{flex:none;display:flex;gap:10px;align-items:flex-start;margin:0;padding:9px 16px;border-bottom:1px solid var(--amb35);background:var(--amb10);color:var(--t1);font-size:12.5px}
.rpp-conflict[hidden]{display:none}
.rpp-conflict svg{flex:none;width:14px;height:14px;margin-top:2px;color:var(--amb)}
.rpp-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}
.rpp-group{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;height:32px;margin:0;padding:0 16px;
  background:var(--bg0);border-bottom:1px solid var(--ln);color:var(--t3);font-size:12px;font-weight:600;letter-spacing:.06em}
.rpp-group .n{font-weight:400;font-variant-numeric:tabular-nums}


.rpp-row{position:relative;display:grid;grid-template-columns:34px minmax(0,1fr) auto 110px;grid-template-areas:"sw text keys state";
  align-items:center;gap:6px 14px;min-height:56px;padding:9px 16px 9px 18px;border-bottom:1px solid var(--ln)}
.rpp-row:hover{background:var(--bg-hover)}
.rpp-row.is-current{background:var(--bg-cur)}
.rpp-row[data-kind=error]::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--red)}
.rpp-row>.rpp-switch{grid-area:sw}
.rpp-row-text{grid-area:text;min-width:0}
.rpp-row-title{display:block;overflow:hidden;overflow-wrap:anywhere;font-size:14px;font-weight:600;color:var(--t1);cursor:pointer}
.rpp-row-desc{display:block;overflow:hidden;overflow-wrap:anywhere;margin-top:3px;font-size:13px;color:var(--t2)}
.rpp-row-usage{display:none;margin-top:4px;font-size:12.5px;line-height:1.7;color:var(--t2)}
.rpp-row-keys{grid-area:keys;display:flex;flex-direction:column;gap:6px;align-items:flex-end}
.rpp-row-state{grid-area:state;min-width:0;display:flex;justify-content:flex-end}


.rpp-state{display:inline-flex;align-items:center;gap:6px;max-width:100%;height:22px;padding:0 8px;border-radius:var(--r1);
  border:1px solid transparent;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rpp-state::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}
.rpp-state>span{overflow:hidden;text-overflow:ellipsis}
.rpp-state[data-kind=on]{color:var(--t1)}
.rpp-state[data-kind=on]::before{background:var(--g)}
.rpp-state[data-kind=off]{color:var(--t3)}
.rpp-state[data-kind=off]::before{background:var(--t3)}
.rpp-state[data-kind=legacy]{color:var(--t2);border:1px dashed var(--ln3)}
.rpp-state[data-kind=legacy]::before{background:transparent;border:1px solid var(--t2);width:5px;height:5px}
.rpp-state[data-kind=error]{color:var(--red-t);background:var(--red10);border-color:var(--red35)}
.rpp-state[data-kind=error]::before{background:var(--red)}
.rpp-state[data-kind=dep]{color:var(--t1);background:var(--amb10);border-color:var(--amb35)}
.rpp-state[data-kind=dep]::before{background:var(--amb)}


.rpp-key{display:flex;align-items:center;gap:4px}
.rpp-key-cap{font-size:12px;color:var(--t3);margin-right:4px;white-space:nowrap}
.rpp-key .rpp-input{width:136px;font-family:var(--mono);font-size:12px}
.rpp-key.is-rec .rpp-input{border-color:var(--g);color:var(--g);background:var(--g10)}
.rpp-key.is-rec .rpp-input::placeholder{color:var(--g)}


.rpp-aside{min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;background:var(--bg1);border-left:1px solid var(--ln)}
.rpp-sec{padding:16px 18px 18px;border-bottom:1px solid var(--ln)}
.rpp-sec-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 12px;color:var(--t3);font-size:12px;font-weight:600;letter-spacing:.08em}
.rpp-sec-head .n{font-weight:400}
.rpp-usage-title{margin:0;font-size:15px;font-weight:600;color:var(--t1)}
.rpp-usage-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 10px}
.rpp-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--r1);background:var(--bg2);border:1px solid var(--ln2);color:var(--t2);font-size:12px}
.rpp-usage-body{margin:0;color:var(--t2);font-size:13px;line-height:1.75}
.rpp-usage-err{margin:10px 0 0;padding:8px 10px;border-radius:var(--r2);background:var(--red10);border:1px solid var(--red35);color:var(--red-t);font-size:12px;overflow-wrap:anywhere}
.rpp-usage-err[hidden]{display:none}

.rpp-kitem{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 10px;padding:7px 0}
.rpp-kitem+.rpp-kitem{border-top:1px solid var(--ln)}
.rpp-kitem-label{min-width:0}
.rpp-kitem-label b{display:block;font-weight:400;font-size:13px;color:var(--t1);overflow-wrap:anywhere}
.rpp-kitem-label small{display:block;font-size:12px;color:var(--t3)}
.rpp-kitem.is-idle .rpp-kitem-label b{color:var(--t2)}
.rpp-fielderr{grid-column:1/-1;margin:0;color:var(--red-t);font-size:12px}
.rpp-fielderr:empty{display:none}

.rpp-pgroup+.rpp-pgroup{margin-top:14px}
.rpp-pgroup-cap{margin:0 0 4px;color:var(--t3);font-size:12px}
.rpp-param{display:grid;grid-template-columns:minmax(0,1fr) 112px;align-items:center;gap:4px 10px;min-height:36px}
.rpp-param>span{font-size:13px;color:var(--t1)}
.rpp-param .rpp-input{width:100%}
.rpp-param .rpp-switch{justify-self:end}


.rpp-empty{display:grid;place-items:center;gap:10px;padding:64px 16px;color:var(--t3);text-align:center}


.rpp-rec-hint{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:8;display:flex;align-items:center;gap:10px;
  height:34px;padding:0 14px;border-radius:17px;background:var(--bg1);border:1px solid var(--g);color:var(--t1);font-size:12.5px;white-space:nowrap;
  box-shadow:0 8px 24px rgb(0 0 0/.5)}
.rpp-rec-hint[hidden]{display:none}
.rpp-rec-hint::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--g)}
.rpp-rec-hint kbd{font:12px var(--mono);color:var(--g)}


.rpp-confirm-layer{position:absolute;inset:0;z-index:20;display:grid;place-items:center;background:rgb(0 0 0/.55)}
.rpp-confirm-layer[hidden]{display:none}
.rpp-confirm{width:min(440px,calc(100% - 32px));padding:20px 20px 16px;border-radius:var(--r3);background:var(--bg1);border:1px solid var(--ln2);box-shadow:0 16px 48px rgb(0 0 0/.6)}
.rpp-confirm h3{margin:0 0 6px;font-size:15px;font-weight:600}
.rpp-confirm p{margin:0;color:var(--t2);font-size:13px}
.rpp-confirm-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}


.rpp-classic-entry{position:relative;isolation:isolate;width:100%;height:100%;min-width:0;min-height:0;padding:0;margin:0;border:0;border-radius:0;box-shadow:none;
  background:transparent;color:#fff;font:calc(30px * var(--rc-s)) var(--rpen-font-family);letter-spacing:normal;cursor:pointer}
.rpp-classic-entry:hover{background:transparent}
.rpp-classic-entry:focus-visible{outline:2px solid var(--rpen-accent,#ffdc70);outline-offset:2px}
.rpp-classic-entry[hidden]{display:none}


@container rpp (max-width:1100px){
  .rpp-content{display:block;overflow:auto;overscroll-behavior:contain}
  .rpp-listwrap{display:block}
  .rpp-list{overflow:visible}
  .rpp-group{position:static}
  .rpp-aside{overflow:visible;border-left:0;border-top:1px solid var(--ln2);display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr))}
  .rpp-aside .rpp-sec{border-right:1px solid var(--ln)}
  .rpp-sec-usage{display:none}
  .rpp-row.is-current .rpp-row-desc{display:none}
  .rpp-row.is-current .rpp-row-usage{display:block}
}
@container rpp (max-width:880px){
  .rpp-head{flex-wrap:wrap;padding:10px 12px;row-gap:10px}
  .rpp-search{order:3;flex:1 1 100%;margin-left:0}
  .rpp-main{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
  .rpp-nav{display:flex;flex-wrap:nowrap;gap:4px;padding:8px 10px;overflow:auto;border-right:0;border-bottom:1px solid var(--ln)}
  .rpp-nav-label{display:none}
  .rpp-cat{width:auto;height:32px;margin:0;gap:8px;flex:none;white-space:nowrap}
  .rpp-row{grid-template-columns:34px minmax(0,1fr) auto;grid-template-areas:"sw text state" ". keys keys"}
  .rpp-row-keys{align-items:flex-start}
  .rpp-row-keys:empty{display:none}
  .rpp-aside{grid-template-columns:minmax(0,1fr)}
}
@container rpp (max-width:560px){
  .rpp-head-actions{flex-wrap:wrap;gap:4px}
  .rpp-kitem{grid-template-columns:minmax(0,1fr)}
  .rpp-key{max-width:100%;flex-wrap:wrap}
  .rpp-brand span,.rpp-count{display:none}
  .rpp-btn{padding:0 9px}
  .rpp-row-state{max-width:120px}
  .rpp-key .rpp-input{width:112px}
}
@media (prefers-reduced-motion:reduce){
  .rpp-panel *,.rpp-panel *::before,.rpp-panel *::after{transition:none!important}
}

dialog.rpp-panel{position:fixed;inset:0;margin:auto;transform:none;width:min(1680px,96vw);height:min(980px,92vh);max-width:96vw;max-height:92vh;padding:0;display:none}dialog.rpp-panel[open]{display:flex}.rpp-panel::backdrop{background:#000b}.rpp-panel button,.rpp-panel input,.rpp-panel select{box-shadow:none}.rpp-classic-entry{position:fixed;z-index:200}.rpp-panel h2,.rpp-panel h3,.rpp-panel p{font-family:inherit}.rpp-panel .rpp-head{margin:0}.rpp-panel [hidden]{display:none!important}
.rpp-nav,.rpp-category{display:block}
.rpp-category{position:relative;margin:0;padding:0;border:0;background:transparent}
.rpp-panel input.rpp-switch{padding:0;min-width:34px;max-width:34px;inline-size:34px;min-inline-size:34px;max-inline-size:34px;min-height:18px;max-height:18px;flex:0 0 34px;box-sizing:border-box}
.rpp-panel .rpp-input:focus-visible{outline:2px solid var(--g);outline-offset:1px}
.rpp-panel .rpp-input{caret-color:var(--g)}
.rpp-panel ::selection{background:var(--bg-cur);color:var(--t1)}
.rpp-panel .rpp-input[type=search]::-webkit-search-cancel-button{appearance:none}
.rpp-panel .rpp-confirm-layer>.rpp-confirm{display:block;position:relative;max-width:calc(100% - 32px);max-height:calc(100% - 32px);overflow:auto;margin:0;color:var(--t1)}
.rpp-row{scroll-margin-block:36px 8px}
.rpp-sec-head,.rpp-group{color:var(--t2);font-size:13px;letter-spacing:normal}
.rpp-row.is-current .rpp-row-desc{color:var(--t1)}
.rpp-aside .rpp-sec{min-width:0;overflow-wrap:anywhere}
.rpp-list,.rpp-aside{scrollbar-gutter:stable}
@container rpp (max-width:880px){.rpp-nav{display:flex}}
`;


// Skin selectors belong outside the dialog, not inside isolatePanelStyle's scope.
function skinRules() {
  const classic = ':root[data-editor-skin="rpe-classic"] dialog.rpp-panel, :root[data-rpe-classic-active] dialog.rpp-panel';
  const ink = ':root[data-editor-skin="inkline"]:not([data-rpe-classic-active]) dialog.rpp-panel';
  const rule = (root, child, declarations) => root.split(', ').map(s => s + child).join(',') + '{' + declarations.split(';').filter(Boolean).map(d => d + '!important').join(';') + '}';
  const c = (s,d) => rule(classic,s,d), i = (s,d) => rule(ink,s,d);
  return [
    c('', '--bg0:#242424;--bg1:#191919;--bg2:#363636;--bg3:#474747;--bg-in:#111;--bg-hover:#343434;--bg-cur:#473e23;--g:#ffe080;--g24:#b4a153;--ln2:#595854;--t1:#fff;--t2:#e1ded5;--t3:#bcb9af;--r1:0px;--r2:0px;--r3:0px;border:1px solid #b4a153;border-radius:0'),
    c(' .rpp-head','background:#131313;border-bottom:2px solid var(--g24)'),
    c(' .rpp-main','grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)'),
    c(' .rpp-nav','display:flex;flex-direction:row;flex-wrap:nowrap;align-items:center;gap:0;overflow-x:auto;overflow-y:hidden;padding:0;border:0;border-bottom:1px solid var(--ln2);background:#1c1c1c'),
    c(' .rpp-nav-label','display:none'),
    c(' .rpp-cat','width:auto;flex:none;white-space:nowrap;margin:0;height:42px;padding:0 15px;border-radius:0;border-right:1px solid var(--ln2)'),
    c(' .rpp-cat[aria-current=true]','background:var(--g);color:#201e19;box-shadow:none'),
    c(' .rpp-cat[aria-current=true] .n','color:#483e24'),c(' .rpp-cat[aria-current=true] .n i','color:inherit'),
    c(' .rpp-group','background:#383734;color:var(--g);height:30px'),
    c(' .rpp-switch','border-radius:0'),c(' .rpp-switch::after','border-radius:0'),
    c(' .rpp-row.is-current .rpp-row-title','color:var(--g)'),
    i('', '--bg0:var(--rpen-ink-surface,#1c2028);--bg1:var(--rpen-ink-panel,#151922);--bg2:var(--rpen-ink-button,#272e39);--bg3:var(--rpen-ink-hover,#343b49);--bg-in:#121720;--bg-cur:#263951;--bg-hover:#252e3b;--ln2:#414d60;--t1:var(--rpen-ink-button-text,#edf3ff);--t2:#c1cedf;--t3:#a1b3cc;--g:var(--rpen-ink-accent,#8fbaff);--g24:#53729b;--r1:6px;--r2:8px;--r3:16px;border-radius:16px;border:1px solid var(--ln2)'),
    i(' .rpp-head','background:var(--bg0);border-bottom:1px solid var(--ln2)'),
    i(' .rpp-search .rpp-input','border-radius:18px'),
    i(' .rpp-cat[aria-current=true]','background:var(--bg-cur);color:var(--g);box-shadow:none;font-weight:600'),
    i(' .rpp-group','color:var(--g);background:var(--bg0);height:38px'),
    i(' .rpp-row','margin:3px 8px;border-radius:9px;border-bottom:0'),
    i(' .rpp-row.is-current','box-shadow:inset 0 0 0 1px var(--g24)'),
    i(' .rpp-state[data-kind=on]','color:var(--g);background:var(--bg-cur);border-radius:12px'),
    '@container rpp (min-width: 950px){'+i(' .rpp-main','grid-template-columns:clamp(180px,16cqw,234px) minmax(0,1fr)')+i(' .rpp-nav','padding:18px 12px')+i(' .rpp-cat','height:40px;margin:4px 0')+'}'
  ].join('\n');
}
