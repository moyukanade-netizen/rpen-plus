export const LOBBY_CSS = `
.rpen-plus-lobby-toggle{--lobby-entry-bg:#173b32;--lobby-entry-hover:#205145;--lobby-entry-pressed:#122e28;--lobby-entry-border:#67d5ac;--lobby-entry-text:#a9f0d3;--lobby-entry-radius:30px;position:fixed!important;inset:auto 18px 18px auto;z-index:1000!important;display:block!important;box-sizing:border-box;min-height:0!important;padding:11px 22px!important;border:1px solid var(--lobby-entry-border)!important;border-radius:var(--lobby-entry-radius)!important;background:var(--lobby-entry-bg)!important;color:var(--lobby-entry-text)!important;box-shadow:0 6px 24px #0005!important;font:600 14px/1.4 system-ui,sans-serif!important;white-space:nowrap;max-width:calc(100vw - 16px);overflow:hidden;text-overflow:ellipsis;appearance:none;transform:none!important;translate:none!important;scale:none!important;text-shadow:none!important;-webkit-app-region:no-drag}
:root[data-editor-skin=inkline] .rpen-plus-lobby-toggle{--lobby-entry-bg:var(--rpen-ink-button,#22252c);--lobby-entry-hover:var(--rpen-ink-hover,#343b49);--lobby-entry-pressed:var(--rpen-ink-press,#1a222e);--lobby-entry-border:var(--rpen-ink-accent,#8fbaff);--lobby-entry-text:var(--rpen-ink-button-text,#edf3ff);--lobby-entry-radius:8px}
:root:is([data-editor-skin=rpe-classic],[data-rpe-classic-active]) .rpen-plus-lobby-toggle{--lobby-entry-bg:#262626;--lobby-entry-hover:#454545;--lobby-entry-pressed:#191919;--lobby-entry-border:#b4a153;--lobby-entry-text:#fff0b0;--lobby-entry-radius:2px}
.rpen-plus-lobby-toggle:not([data-lobby-entry=floating]){cursor:pointer;touch-action:manipulation;padding:4px 10px!important;box-shadow:none!important;border-radius:min(6px,var(--lobby-entry-radius))!important;font-size:12px!important}
.rpen-plus-lobby-toggle[data-lobby-entry=header]{position:relative!important;inset:auto;z-index:auto!important;flex:0 0 auto;max-width:min(25vw,180px)}
.rpen-plus-lobby-toggle[data-lobby-entry=classic-toolbar]{position:absolute!important;inset:0 auto auto clamp(4px,calc(40px * var(--rc-s,1)),40px);z-index:3!important;padding:1px 6px!important;font-size:clamp(9px,calc(16px * var(--rc-s,1)),14px)!important;max-width:min(30vw,170px)}
.rpen-plus-lobby-toggle[data-lobby-entry=fallback]{inset:8px 8px auto auto}
.rpen-plus-lobby-toggle[data-lobby-entry]:not([data-dragging=true]){transition:background-color .19s ease,box-shadow .19s ease,border-color .19s ease}
@media(hover:hover) and (pointer:fine){.rpen-plus-lobby-toggle[data-lobby-entry]:hover:not([data-dragging=true]){background:var(--lobby-entry-hover)!important}.rpen-plus-lobby-toggle[data-lobby-entry=floating]:hover:not([data-dragging=true]){box-shadow:0 9px 27px #0008,inset 0 0 0 1px color-mix(in srgb,var(--lobby-entry-border) 30%,transparent)!important}}
.rpen-plus-lobby-toggle[data-lobby-entry]:active:not([data-dragging=true]){background:var(--lobby-entry-pressed)!important;box-shadow:inset 0 3px 7px #0008!important;transition-duration:.1s}
.rpen-plus-lobby-toggle[data-dragging=true]{cursor:grabbing!important;transition:none!important;box-shadow:0 10px 30px #0008!important}
.rpen-plus-lobby{
  --lb-bg:#161e23;--lb-panel:#10171b;--lb-raised:#222e34;--lb-line:#354249;--lb-text:#edf5f3;--lb-muted:#adc0c4;
  --lb-accent:#82e1bb;--lb-tint:#203e36;--lb-ink:#0b2a21;--lb-radius:8px;
  container:lobby / inline-size;position:fixed!important;z-index:1000!important;right:8px;bottom:8px;
  width:min(900px,95vw);height:min(700px,96vh);display:flex!important;flex-direction:column;box-sizing:border-box;
  color-scheme:dark;color:var(--lb-text)!important;background:var(--lb-bg)!important;border:1px solid var(--lb-line)!important;
  border-radius:calc(var(--lb-radius) * 1.5)!important;box-shadow:0 16px 56px #0008;overflow:hidden;isolation:isolate;
  font:14px/1.5 system-ui,'Microsoft YaHei',sans-serif!important;text-align:left;-webkit-app-region:no-drag
}
:root:is([data-editor-skin=rpe-classic],[data-rpe-classic-active]) .rpen-plus-lobby{
  --lb-bg:#242424;--lb-panel:#181818;--lb-raised:#333;--lb-line:#505050;--lb-text:#fff;--lb-muted:#ccc;
  --lb-accent:#f1d278;--lb-tint:#473f29;--lb-ink:#241d0e;--lb-radius:2px
}
:root[data-editor-skin=inkline] .rpen-plus-lobby{--lb-accent:var(--rpen-ink-accent,#a1c5ff);--lb-tint:#213448;--lb-ink:#0c1b2e}
.rpen-plus-lobby[hidden],.rpen-plus-lobby-toggle[hidden],.rpen-plus-lobby [hidden]{display:none!important}
.rpen-plus-lobby *{box-sizing:border-box;min-width:0;letter-spacing:normal;font-family:inherit;scrollbar-color:var(--lb-line) transparent;scrollbar-width:thin}
.rpen-plus-lobby :is(p,h2,h3,ul,form,details,aside,nav,section){margin:0;padding:0;position:static;max-width:none}
.rpen-plus-lobby :is(p,small,span,label,strong,summary,code,time,form,section,aside,nav,div){color:inherit;font:inherit;overflow-wrap:anywhere}
.rpen-plus-lobby strong{font-weight:650}.rpen-plus-lobby :is(small,time,.lobby-hint,.lobby-field-hint,.lobby-auth-footnote,.lobby-room-count){font-size:12px;line-height:1.55;color:var(--lb-muted)}
.rpen-plus-lobby button::before,.rpen-plus-lobby button::after,.rpen-plus-lobby-toggle::before,.rpen-plus-lobby-toggle::after{content:none!important;display:none!important}
.rpen-plus-lobby button,.rpen-plus-lobby input:not([type=checkbox]){
  position:static;appearance:none;box-sizing:border-box;min-height:34px;max-width:100%;margin:0;padding:7px 11px!important;
  background:var(--lb-raised)!important;border:1px solid var(--lb-line)!important;border-radius:var(--lb-radius)!important;
  box-shadow:none!important;color:var(--lb-text)!important;font:500 13px/1.45 system-ui,'Microsoft YaHei',sans-serif!important;text-indent:0!important;text-transform:none!important
}
.rpen-plus-lobby button{display:inline-flex;align-items:center;justify-content:center;width:auto;height:auto;cursor:pointer;white-space:normal;overflow-wrap:anywhere}
.rpen-plus-lobby button:hover:not(:disabled){border-color:var(--lb-accent)!important;filter:brightness(1.1)}
.rpen-plus-lobby button:active{filter:brightness(.9)}.rpen-plus-lobby button:disabled{cursor:default;opacity:.55}
.rpen-plus-lobby :is(button,input,summary):focus-visible,.rpen-plus-lobby-toggle:focus-visible{outline:2px solid var(--lb-accent,#82e1bb)!important;outline-offset:2px}
.rpen-plus-lobby input:not([type=checkbox]){display:block;width:100%;height:40px;background:var(--lb-panel)!important;caret-color:var(--lb-accent)}
.rpen-plus-lobby input::placeholder{color:var(--lb-muted)}.rpen-plus-lobby input:focus{border-color:var(--lb-accent)!important}
.rpen-plus-lobby input[aria-invalid=true]{border-color:#ff9797!important}.rpen-plus-lobby label{display:grid;gap:5px;color:var(--lb-muted);font-size:13px}
.rpen-plus-lobby :is(.lobby-primary,.lobby-compose button,.lobby-create button,.lobby-join button,.collab-primary:not(:disabled)){
  background:var(--lb-accent)!important;color:var(--lb-ink)!important;border-color:transparent!important;font-weight:700!important
}
.rpen-plus-lobby>header{flex:none;display:flex;align-items:center;gap:10px;padding:11px 16px;background:var(--lb-panel);border-bottom:1px solid var(--lb-line);cursor:move;touch-action:none;user-select:none}
.rpen-plus-lobby h2{color:var(--lb-text)!important;font-size:17px!important;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-right:auto}
.rpen-plus-lobby .lobby-status{color:var(--lb-muted);font-size:12px;max-width:46%;max-height:52px;overflow:auto;line-height:1.5}
.rpen-plus-lobby>header button{flex:none}.rpen-plus-lobby>header button[aria-expanded]{color:var(--lb-accent)!important;background:var(--lb-tint)!important}
.rpen-plus-lobby .lobby-content{position:relative;flex:1;min-height:0;overflow:hidden}
.rpen-plus-lobby .lobby-content[data-view=auth]{display:flex;overflow:auto;padding:24px 5%}
.rpen-plus-lobby .lobby-auth-card{display:grid;grid-template-columns:minmax(200px,1fr) minmax(300px,1.2fr);gap:7%;align-items:center;width:100%;max-width:740px;margin:auto}
.rpen-plus-lobby .lobby-intro{display:flex;flex-direction:column;align-items:flex-start}
.rpen-plus-lobby .lobby-brand,.rpen-plus-lobby .lobby-brand span{font-size:26px;font-weight:800;line-height:1.1;letter-spacing:-.04em}
.rpen-plus-lobby .lobby-brand span{color:var(--lb-accent)}.rpen-plus-lobby .lobby-intro h3{color:inherit;font-size:clamp(22px,3.4cqw,30px);line-height:1.3;margin:22px 0 8px}
.rpen-plus-lobby .lobby-auth-description{color:var(--lb-muted)}.rpen-plus-lobby .lobby-intro small{margin:28px 0 3px}
.rpen-plus-lobby .lobby-intro code{font-size:13px;color:var(--lb-accent);user-select:text}
.rpen-plus-lobby .lobby-auth-form{display:grid;gap:14px}.rpen-plus-lobby .lobby-primary{width:100%;height:42px;font-size:15px!important}
.rpen-plus-lobby .lobby-auth-options,.rpen-plus-lobby .lobby-auth-links{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.rpen-plus-lobby .lobby-auth-links{justify-content:center;margin:14px 0 6px;color:var(--lb-muted);font-size:13px}
.rpen-plus-lobby :is(.lobby-auth-options,.lobby-auth-links) button{background:transparent!important;color:var(--lb-accent)!important;border-color:transparent!important;padding:5px 7px!important}
.rpen-plus-lobby .lobby-auth-footnote{text-align:center}.rpen-plus-lobby .lobby-auth-error{color:#ffaaaa;font-size:13px}.rpen-plus-lobby .lobby-auth-error:empty{display:none}
.rpen-plus-lobby .lobby-check{display:inline-flex!important;align-items:center;gap:9px;min-height:34px;cursor:pointer;user-select:none;pointer-events:auto!important;color:var(--lb-text)}
.rpen-plus-lobby .lobby-check input[type=checkbox]{appearance:checkbox!important;-webkit-appearance:checkbox!important;accent-color:var(--lb-accent)!important;display:inline-block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;position:static!important;transform:none!important;flex:0 0 18px!important;width:18px!important;height:18px!important;min-width:18px!important;min-height:18px!important;max-width:18px!important;max-height:18px!important;margin:0!important;padding:0!important;cursor:pointer;background:none!important;box-shadow:none!important}
.rpen-plus-lobby .lobby-check input::before,.rpen-plus-lobby .lobby-check input::after{display:none!important;content:none!important}
.rpen-plus-lobby .lobby-columns{display:grid;grid-template-columns:clamp(224px,29cqw,290px) minmax(0,1fr);height:100%}
.rpen-plus-lobby .lobby-sidebar{display:flex;flex-direction:column;min-height:0;width:auto;background:var(--lb-panel);border-right:1px solid var(--lb-line);overflow:auto}
.rpen-plus-lobby .lobby-user{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:6px;padding:15px 14px 10px}
.rpen-plus-lobby .lobby-user>span{grid-column:1/-1}
.rpen-plus-lobby .lobby-user>button:first-of-type{grid-area:3/1}.rpen-plus-lobby .lobby-user>button:last-of-type{grid-area:3/2}
.rpen-plus-lobby details{border:0}
.rpen-plus-lobby .lobby-user>span:first-child{font-size:16px;font-weight:650;width:100%;overflow-wrap:anywhere}
.rpen-plus-lobby .lobby-user>button{min-height:28px;font-size:12px!important;padding:4px 7px!important}
.rpen-plus-lobby .lobby-room-count{width:100%;order:-1}.rpen-plus-lobby .lobby-user>span:first-child{order:-2}
.rpen-plus-lobby .lobby-sidebar .lobby-search{width:calc(100% - 28px);margin:4px 14px 8px;height:36px;background:var(--lb-bg)!important}
.rpen-plus-lobby .lobby-rooms{display:block!important;flex:1;min-height:105px;width:100%!important;overflow:auto;padding:4px 10px 12px}
.rpen-plus-lobby .lobby-rooms strong,.rpen-plus-lobby .lobby-rooms p{display:block;margin:9px 8px 5px;font-size:12px;color:var(--lb-muted)}
.rpen-plus-lobby .lobby-rooms button{display:flex;width:100%;text-align:left;justify-content:space-between;gap:6px;min-height:39px;margin-bottom:3px;padding:8px!important;border-color:transparent!important;background:transparent!important}
.rpen-plus-lobby .lobby-rooms button[aria-current=true]{color:var(--lb-accent)!important;background:var(--lb-tint)!important;font-weight:650!important}
.rpen-plus-lobby .lobby-unread{flex:none;background:var(--lb-accent);color:var(--lb-ink);padding:1px 6px;border-radius:var(--lb-radius);font-size:11px}
.rpen-plus-lobby .lobby-room-tools{flex:none;max-height:48%;overflow:auto;border-top:1px solid var(--lb-line);padding:8px 16px 14px}
.rpen-plus-lobby summary{font-size:13px;cursor:pointer;padding:7px 0;color:var(--lb-text)}.rpen-plus-lobby details form{display:grid;gap:9px;padding:6px 0 12px}
.rpen-plus-lobby .lobby-chat{display:flex;flex-direction:column;min-height:0;position:relative}
.rpen-plus-lobby .lobby-empty{margin:auto;text-align:center;padding:20px}.rpen-plus-lobby .lobby-empty h3{font-size:21px;color:inherit;margin-bottom:6px}.rpen-plus-lobby .lobby-empty p{color:var(--lb-muted)}
.rpen-plus-lobby .lobby-channel-header{display:flex;gap:9px;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid var(--lb-line);position:relative;flex-wrap:wrap}
.rpen-plus-lobby .lobby-channel-title{flex:1 1 95px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;font-weight:650}
.rpen-plus-lobby .lobby-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.rpen-plus-lobby .lobby-actions button{font-size:12px!important;padding:4px 7px!important;min-height:30px}
.rpen-plus-lobby .lobby-room-id[open]{position:absolute;z-index:3;right:12px;top:8px;max-width:calc(100% - 24px);background:var(--lb-panel);border:1px solid var(--lb-line);border-radius:var(--lb-radius);padding:6px 14px 14px;box-shadow:0 8px 20px #0005}
.rpen-plus-lobby .lobby-room-id code{display:block;user-select:text;margin:6px 0 10px}
.rpen-plus-lobby .lobby-log{flex:1;min-height:0;overflow:auto;overflow-anchor:none;padding:16px 20px;user-select:text}
.rpen-plus-lobby .lobby-message{display:flex;gap:10px;align-items:flex-start;margin-bottom:17px}
.rpen-plus-lobby .lobby-message[data-own=true]{flex-direction:row-reverse}.rpen-plus-lobby .lobby-message[data-own=true] .lobby-message-meta{justify-content:flex-end}
.rpen-plus-lobby .lobby-avatar{display:block;position:relative;width:34px;height:34px;flex:none;overflow:hidden;border-radius:var(--lb-radius);background:var(--lb-raised)}
.rpen-plus-lobby .lobby-avatar :is(canvas,img){display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.rpen-plus-lobby .lobby-message-body{max-width:82%}.rpen-plus-lobby .lobby-message-meta{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px;color:var(--lb-muted);font-size:12px;margin-bottom:4px}
.rpen-plus-lobby .lobby-message-meta time{font-size:11px}.rpen-plus-lobby .lobby-mine{color:var(--lb-accent)}
.rpen-plus-lobby .lobby-message-text{padding:9px 13px;border-radius:var(--lb-radius);background:var(--lb-raised);white-space:pre-wrap;width:fit-content;line-height:1.6}
.rpen-plus-lobby [data-own=true] .lobby-message-text{background:var(--lb-tint);margin-left:auto}.rpen-plus-lobby .lobby-invitation{font-size:12px;color:var(--lb-muted);padding-top:6px}
.rpen-plus-lobby .lobby-history-load{align-self:center;margin:6px}.rpen-plus-lobby .lobby-compose{display:flex;gap:10px;align-items:center;padding:12px 16px 16px;border-top:1px solid var(--lb-line)}
.rpen-plus-lobby .lobby-compose input{flex:1}.rpen-plus-lobby .lobby-compose button{flex:none;min-width:68px;min-height:40px}
.rpen-plus-lobby .lobby-avatar-settings{display:flex;flex-direction:column;gap:12px;position:absolute;inset:0;z-index:5;overflow:auto;background:var(--lb-bg);padding:22px}
.rpen-plus-lobby .lobby-avatar-preview .lobby-avatar,.rpen-plus-lobby .lobby-avatar-preview>canvas{width:128px;height:128px}
.rpen-plus-lobby .lobby-avatar-choices,.rpen-plus-lobby .lobby-avatar-crop{display:flex;flex-wrap:wrap;gap:8px}.rpen-plus-lobby .lobby-avatar-choices button{display:grid;gap:6px}.rpen-plus-lobby .lobby-avatar-choices canvas{width:40px;height:40px}
.rpen-plus-lobby .lobby-avatar-crop canvas{width:min(256px,100%);height:auto;touch-action:none;cursor:grab}.rpen-plus-lobby .lobby-avatar-crop input{flex-basis:100%}
.rpen-plus-lobby-toggle[data-lobby-entry=floating]{touch-action:none;user-select:none;cursor:grab}
.rpen-plus-lobby .lobby-resize-handle{background:transparent!important;border:0!important;border-radius:0!important;padding:0!important;min-height:0!important;min-width:0!important;opacity:.7}
.rpen-plus-lobby .lobby-resize-se{background:repeating-linear-gradient(135deg,transparent 0 5px,#8ac2a488 5px 6px,transparent 6px 9px)!important;clip-path:polygon(100% 0,100% 100%,0 100%)}
.rpen-plus-lobby.rpen-plus-collaboration-window{z-index:1001!important;right:auto;bottom:auto;width:520px;height:540px}
.rpen-plus-collaboration-window>.lobby-status{padding:12px 20px 0;max-width:100%;color:var(--lb-accent)}
.rpen-plus-lobby .lobby-collaboration{overflow:auto;min-height:0;flex:1;padding:12px 20px 24px}.rpen-plus-lobby .lobby-collaboration h3{font-size:20px;line-height:1.4;color:inherit;overflow-wrap:anywhere;margin-bottom:6px}
.rpen-plus-lobby .lobby-collaboration-actions{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 10px}.rpen-plus-lobby .lobby-collaboration>strong{display:block;margin:24px 0 6px}
.rpen-plus-lobby .lobby-invitation{display:grid;gap:6px;padding:12px 14px;background:var(--lb-raised);border-radius:var(--lb-radius);min-width:min(222px,53cqw);font-size:13px}
.rpen-plus-lobby .lobby-invitation strong{font-size:15px;color:var(--lb-text)}
.rpen-plus-lobby .lobby-invitation button{margin-top:4px}
.rpen-plus-lobby .collab-confirm{margin-top:16px;padding:14px;background:var(--lb-panel);border-radius:var(--lb-radius);display:grid;gap:10px;line-height:1.65}
.rpen-plus-lobby .collab-confirm .lobby-collaboration-actions{margin:2px 0 0}
.rpen-plus-lobby .collab-feedback{color:var(--lb-accent);margin:10px 0;font-size:13px;overflow-wrap:anywhere}
.rpen-plus-lobby .collab-feedback:empty{display:none}.rpen-plus-lobby .collab-feedback[data-failed=true]{color:#ffb5ad}
.rpen-plus-lobby .collab-request{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;border-top:1px solid var(--lb-line);padding:10px 0}
.rpen-plus-lobby .collab-request span,.rpen-plus-lobby .lobby-members span{overflow-wrap:anywhere;unicode-bidi:plaintext}
.rpen-plus-lobby .collab-requests:not(:empty){margin-block:14px}
.rpen-plus-lobby .collab-requests>strong{display:block;margin-bottom:6px}
.rpen-plus-lobby .collab-confirm strong{overflow-wrap:anywhere;unicode-bidi:plaintext}
.rpen-plus-lobby .collab-confirm:not([hidden]){animation:lb-confirm-in .16s cubic-bezier(.16,1,.3,1)}
@keyframes lb-confirm-in{from{transform:translateY(4px);opacity:.8}to{transform:translateY(0);opacity:1}}
.rpen-plus-lobby .lobby-members{list-style:none}.rpen-plus-lobby .lobby-members li{display:flex;align-items:center;gap:10px;border-top:1px solid var(--lb-line);padding:11px 0}.rpen-plus-lobby .lobby-members small{margin-left:auto;flex:none}.rpen-plus-lobby .lobby-members [data-online=true] small{color:var(--lb-accent)}
.rpen-plus-lobby .lobby-back{display:none!important}
@container lobby (max-width:665px){
  .rpen-plus-lobby .lobby-auth-card{grid-template-columns:1fr;gap:18px;max-width:365px}
  .rpen-plus-lobby .lobby-intro h3{margin:0 0 4px}.rpen-plus-lobby .lobby-intro :is(.lobby-brand,small,.lobby-auth-description){display:none}
  .rpen-plus-lobby .lobby-columns{grid-template-columns:1fr}.rpen-plus-lobby[data-page=rooms] .lobby-chat,.rpen-plus-lobby[data-page=chat] .lobby-sidebar{display:none!important}
  .rpen-plus-lobby[data-page=chat] .lobby-back:not([hidden]){display:inline-flex!important}
  .rpen-plus-lobby>header{gap:6px;padding:8px 10px;flex-wrap:wrap}.rpen-plus-lobby>header .lobby-status{order:5;width:100%;max-width:100%;font-size:11px}
  .rpen-plus-lobby .lobby-channel-header{padding:8px 12px}.rpen-plus-lobby .lobby-log{padding:12px}.rpen-plus-lobby .lobby-compose{padding:8px 14px 12px}
}
@media(prefers-reduced-motion:reduce){.rpen-plus-lobby *,.rpen-plus-lobby-toggle{animation:none!important;transition:none!important}}
`;
