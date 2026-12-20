export function drawJudgeAreas(view,ctx,chart,tempo,seconds,frame,options){
  const {width,height,viewport}=frame;
  if(!view.noteHitAreas?.length||!options.opacity||view.spatialForeground)return;
  const length=Math.hypot(width,height)*2;
  const camera={cx:0,cy:0,rotation:0};
  if(!frame.center&&view.canvas?.dispatchEvent)view.canvas.dispatchEvent(new CustomEvent('rpp-trace-camera',{detail:camera}));
  ctx.save();
  try{
    if(viewport&&!camera.rotation&&!camera.cx&&!camera.cy&&!frame.center){
      ctx.beginPath();ctx.rect(viewport.left,viewport.top,viewport.width,viewport.height);ctx.clip();
    }
    if(camera.rotation){
      const x=width/2-camera.cx*frame.scale,y=height/2+camera.cy*frame.scale;
      ctx.translate(x,y);ctx.rotate(camera.rotation);ctx.translate(-x,-y);
    }
    ctx.fillStyle=ctx.strokeStyle=options.color;ctx.lineWidth=1;
    const seen=new Set();
    for(const h of view.noteHitAreas){
      const line=chart.judgeLineList[h.lineIndex],note=line?.notes?.[h.noteIndex];
      if(!note||note.isFake)continue;
      const remaining=tempo.seconds(note.startTime,line.bpmfactor??1)-seconds;
      if(!(remaining>0&&remaining<=options.lead/1000+1e-9))continue;
      const w=Math.abs(h.pickWidth)*options.width/100;
      if(!(w>0)||![w,h.x1,h.y1,h.pickSine,h.pickCosine].every(Number.isFinite))continue;
      const id=h.lineIndex+':'+h.noteIndex;if(seen.has(id))continue;seen.add(id);
      ctx.save();
      try{
        ctx.translate(h.x1,h.y1);ctx.rotate(Math.atan2(h.pickSine,h.pickCosine));
        ctx.globalAlpha=options.opacity/100;ctx.fillRect(-w/2,-length,w,2*length);
        ctx.globalAlpha=Math.min(1,options.opacity/50);ctx.strokeRect(-w/2,-length,w,2*length);
      }finally{ctx.restore();}
    }
  }finally{ctx.restore();}
}

export function installJudgeArea(api,settings){
  const e=api.editor,button=document.createElement('button');
  button.type='button';button.dataset.rppJudgeArea='true';button.dataset.modInteractive='true';
  button.title='垂直判定区域 · 点击开关，参数见 RPEN++ 设置 → 预览';button.setAttribute('aria-label','垂直判定区域');
  button.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="7" y="2" width="10" height="20" fill="currentColor" fill-opacity=".18"/><path d="M1 17h22M5 9h14"/></svg>';
  let live=true,unpatch=[];
  function options(){return {lead:settings.value('judgeLead'),width:settings.value('judgeWidth'),opacity:settings.value('judgeOpacity'),color:settings.value('judgeColor')};}
  let visible=true;
  const on=()=>visible&&settings.get('judge-area');
  function place(){
    if(!live)return;
    const toolbar=document.querySelector('#rpe-classic-toolbar');
    const classic=toolbar&&(document.documentElement.dataset.editorSkin==='rpe-classic'||document.documentElement.hasAttribute('data-rpe-classic-active'));
    const row=classic?toolbar.children[1]:document.querySelector('.editor-toolbar');
    if(!row){button.remove();return;}
    const anchor=row.querySelector('[data-rpp-format-paint-tool]')||row.querySelector('#toolbar-mode');
    if(button.parentNode!==row||anchor&&anchor.nextSibling!==button)row.insertBefore(button,anchor?.nextSibling??null);
    button.className=classic?'rc-positioned rc-icon'+(on()?' rc-accent':''):on()?'active':'';
    button.style.cssText='display:inline-flex;align-items:center;justify-content:center;padding:2px;flex-shrink:0;'+(classic?'--rc-x:448;--rc-y:17.8;--rc-w:40;--rc-h:40;min-width:0;min-height:0;':'width:30px;height:28px;')+(on()?'color:#69e6ae;box-shadow:inset 0 0 0 1px currentColor;':'');
    button.setAttribute('aria-pressed',String(on()));
  }
  function refresh(){
    if(!on())for(const off of unpatch.splice(0).reverse())off();
    if(on()&&!unpatch.length)for(const v of new Set([e.preview,e.realtimePreview])){
      if(typeof v?.drawScene!=='function')continue;
      unpatch.push(api.patch(v,'drawScene',original=>function(ctx,chart,tempo,seconds,selected,frame,...args){
        const result=original.call(this,ctx,chart,tempo,seconds,selected,frame,...args);
        if(live&&on())drawJudgeAreas(this,ctx,chart,tempo,seconds,frame,options());
        return result;
      }));
    }
    place();e.invalidate?.();
  }
  button.onclick=()=>{visible=!visible;refresh();};
  const observer=new MutationObserver(records=>{if(!button.isConnected||records.some(r=>[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&n.matches?.('#rpe-classic-toolbar,.editor-toolbar,[data-rpp-format-paint-tool]'))))place();});
  observer.observe(document.body,{childList:true,subtree:true});document.addEventListener('rpen-editor-skin-changed',place);
  const off=settings.onChange(key=>{if(key.startsWith('judge'))refresh();});refresh();
  return ()=>{live=false;observer.disconnect();off();document.removeEventListener('rpen-editor-skin-changed',place);for(const stop of unpatch.reverse())stop();button.remove();e.invalidate?.();};
}
