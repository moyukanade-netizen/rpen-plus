import {parseBeat,beatValue,formatBeat,fromNumber} from '@rpen/core/beat.mjs';
import {EASING_NAMES} from '@rpen/ui/easing-picker.mjs';
import {prepareTrace,traceChart} from './trace-events.mjs';

import {previewPositionScale} from '@rpen/core/editor-display.mjs';
export function traceView(view){
  const rect=view.canvas.getBoundingClientRect(),camera={cx:0,cy:0,rotation:0};
  view.canvas.dispatchEvent(new CustomEvent('rpp-trace-camera',{detail:camera}));
  const {cx,cy,rotation}=camera,k=view.viewScale,c=Math.cos(rotation),s=Math.sin(rotation);
  const pos=previewPositionScale(view.aspectRatio??1.5),ox=rect.width/2-cx*k,oy=rect.height/2+cy*k;
  return {rect,k,world(x,y){return {x:((x-ox)*c+(y-oy)*s)/(k*pos.x),y:((x-ox)*s-(y-oy)*c)/(k*pos.y)};},
    screen(p){return {x:ox+k*(c*p.x*pos.x+s*p.y*pos.y),y:oy+k*(s*p.x*pos.x-c*p.y*pos.y)};}};
}
export function installTraceRecorder(api,settings) {
  const e=api.editor, anchor=document.getElementById('curve-trajectory');
  if(!anchor)return ()=>{};
  let closeActive=null;
  function open(music) {
    if(closeActive)return;
    const s=e.session;
    if(e.home||!e.hasDocument||!s?.line||s.largeDocument||s.multiLineActive||e.eventSampler?.active||e.audio.playing||e.playback?.pending)
      return api.notify('请暂停播放、结束取样并打开单线普通谱面','warning');
    const preview=settings?.value('traceCanvas')==='preview',key=settings?.value('traceStraight')||'Shift';
    const wasVisible=e.preview?.visible;
    if(preview&&!wasVisible)e.setPreview(true,{stay:true,autoplay:false});
    const chart=s.chart,index=s.lineIndex,layer=s.eventLayer,factor=s.line.bpmfactor??1;
    const valid=()=>!e.home&&e.session===s&&s.chart===chart&&s.lineIndex===index&&s.eventLayer===layer;
    const tempo=e.timeline.tempo;
    const now=()=>tempo.beat(e.chartSeconds(),factor);
    const start=Math.max(0,Math.round(now()*32)/32);
    const dialog=document.createElement(preview?'div':'dialog');dialog.className='rpp-trace';
    dialog.innerHTML=`<style>
    .rpp-trace[open]{display:block;width:min(1060px,94vw);max-height:94vh;overflow:auto;padding:18px;background:#151d23;color:#eaf1f2;border:1px solid #40515a;border-radius:14px;margin:auto}
    .rpp-trace::backdrop{background:#050a10ad}.rpp-trace section{display:flex;flex-wrap:wrap;gap:16px;margin:12px 0}
    .rpp-trace canvas{width:100%;height:auto;display:block;touch-action:none;cursor:crosshair;background:#0a1116;border-radius:8px}
    .rpp-trace aside{flex:1 0 215px;display:grid;align-content:start;gap:9px}.rpp-trace label,.rpp-trace footer{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .rpp-trace input:not([type=checkbox]),.rpp-trace select{width:118px;min-width:0}.rpp-trace output{display:block;color:#9fdad1;min-height:2.8em;white-space:normal}.rpp-trace button:last-child{background:#8be3bc;color:#0a2720}
    </style><strong>${music?'跟音乐录制':'手绘轨迹'} · 线 ${index} / 层 ${layer}</strong>
    <section><div style="flex:3 1 480px"><canvas width="1350" height="900"></canvas>
    <small>${music?'按下开始播放，移动鼠标，松开结束。保留停顿和快慢，沿用编辑器播放速度。':'拖动绘制，按住 '+key+' 拉直线，松开鼠标预览。缓动作用于整条路径。'} 坐标为当前层局部值。</small></div>
    <aside><label>开始拍<input id="a"></label><label>结束拍<input id="b" ${music?'readonly':''}></label>
    <label>事件 / 拍<input id="density" type="number" min="1" max="512" value="32"></label>
    <label style="${music?'display:none':''}">缓动<select id="ease"></select></label>
    <label>平滑半径<input id="radius" type="number" min="0" max="64" value="${music?0:5}"></label>
    <label>原始轨迹对比<input id="compare" type="checkbox" checked></label>
    <label>生成角度<input id="rotate" type="checkbox"></label>
    <label>偏移 °<input id="offset" type="number" value="0"></label>
    <output aria-live="polite"></output><footer><button id="exit">取消</button><button id="reset">重绘</button><button id="apply" disabled>生成事件</button></footer></aside></section>`;
    const q=id=>dialog.querySelector('#'+id),canvas=dialog.querySelector('canvas'),ctx=canvas.getContext('2d'),status=dialog.querySelector('output');
    let hud,layout=()=>{},watchSize, map=null,watch=0,armed=false;
    const startButton=document.createElement('button');startButton.textContent='开始录制';
    const project=p=>map?map.screen(p):{x:675+p.x,y:450-p.y};
    function arm(value){
      armed=value;if(!preview)return;
      hud.hidden=!value;canvas.style.pointerEvents=value?'auto':'none';dialog.style.display=value?'none':'block';
      if(value)canvas.focus({preventScroll:true});
    }
    function sync(){
      if(dead)return;
      if(!valid()||!e.preview.visible){close();return;}
      const next=traceView(e.preview),r=next.rect;
      if(next.k>0&&r.width&&r.height){
        const changed=!map||map.rect.width!==r.width||map.rect.height!==r.height||map.k!==next.k||JSON.stringify(map.screen({x:1,y:2}))!==JSON.stringify(next.screen({x:1,y:2}));
        if(changed&&pointer!==null){reset('视角已改变，请重新录制');}
        map=next;startButton.disabled=false;hud.style.top=Math.max(6,r.top+10)+'px';hud.style.left=(r.left+r.width/2)+'px';
        Object.assign(canvas.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
        if(changed){canvas.width=Math.round(r.width*devicePixelRatio);canvas.height=Math.round(r.height*devicePixelRatio);paint();}
      }
      watch=requestAnimationFrame(sync);
    }
    function escape(ev){if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();if(armed)reset();else close();}}
    EASING_NAMES.slice(0,29).forEach((name,i)=>q('ease').add(new Option(`${i+1} · ${name}`,i+1)));
    const fmt=n=>formatBeat(fromNumber(n));q('a').value=fmt(start);q('b').value=music?'随录制确定':fmt(start+4);
    let points=[],result=null,pointer=null,frame=0,token=0,origin=0,latest,straight=false,owned=false,dead=false;
    const readBeat=id=>beatValue(parseBeat(q(id).value));
    function paint(){
      ctx.resetTransform();ctx.clearRect(0,0,canvas.width,canvas.height);
      if(map)ctx.scale(devicePixelRatio,devicePixelRatio);
      if(!preview){ctx.strokeStyle='#23323b';ctx.lineWidth=1;ctx.beginPath();
      for(let i=-8;i<=8;i++){ctx.moveTo(675+i*75,0);ctx.lineTo(675+i*75,900);ctx.moveTo(0,450+i*75);ctx.lineTo(1350,450+i*75);}ctx.stroke();
      }
      function path(list,color){ctx.strokeStyle=color;ctx.lineWidth=4;ctx.beginPath();for(const p of list){const v=project(p);ctx.lineTo(v.x,v.y);}ctx.stroke();}
      if(!result||q('compare').checked)path(points,'#9eafbb');
      if(result)path(result.samples,'#69efbc');
      for(const p of [points[0],points.at(-1)])if(p){ctx.fillStyle='#fff';ctx.beginPath();const v=project(p);ctx.arc(v.x,v.y,6,0,2*Math.PI);ctx.fill();}
    }
    function refresh(){
      result=null;q('apply').disabled=true;
      try{
        if(points.length<2)throw Error(preview?'调好镜头，点开始录制后拖动。Esc 返回。':'在左侧画布拖动鼠标开始');
        const a=readBeat('a'),span=points.at(-1).t;
        if(music&&!(span>0))throw Error('录制太短，请重绘');
        const b=music?a+span:readBeat('b');if(music)q('b').value=fmt(b);
        result=prepareTrace(music?points.map(p=>({...p,t:p.t/span})):points,{start:a,end:b,music,density:q('density').valueAsNumber,radius:q('radius').valueAsNumber,offset:q('offset').valueAsNumber,type:+q('ease').value});
        status.textContent=`每轴 ${result.samples.length-1} 段 · 共 ${(result.samples.length-1)*(q('rotate').checked?3:2)} 条事件`;
        q('apply').disabled=false;
      }catch(err){status.textContent=err.message;}
      layout();paint();
    }
    function stop(){token++;cancelAnimationFrame(frame);const pid=pointer;pointer=null;if(pid!==null&&canvas.hasPointerCapture(pid))canvas.releasePointerCapture(pid);if(owned&&e.session===s)e.pause();owned=false;}
    function reset(message){stop();arm(false);points=[];straight=false;refresh();if(music)q('b').value='随录制确定';if(message)status.textContent=message;}
    function close(){if(dead)return;dead=true;watchSize?.disconnect();hud?.remove();stop();cancelAnimationFrame(watch);window.removeEventListener('keydown',escape,true);canvas.remove();dialog.remove();if(preview&&!wasVisible&&e.session===s&&!e.home)e.setPreview(false,{stay:true,autoplay:false});closeActive=null;}
    closeActive=close;dialog.oncancel=close;dialog.onclose=close;q('exit').onclick=close;q('reset').onclick=()=>reset();
    dialog.oninput=()=>{if(pointer===null)refresh();};
    q('apply').onclick=()=>{
      if(!result||pointer!==null)return;
      try{if(!valid())throw Error('谱面、线或事件层已改变，请重新录制');
        const next=traceChart(chart,index,layer,result,q('rotate').checked);
        s.commit(music?'RPEN++ 跟音乐录制':'RPEN++ 手绘轨迹',next);close();
      }catch(err){status.textContent=err.message;}
    };
    const position=ev=>{const r=canvas.getBoundingClientRect();if(map)return map.world(ev.clientX-r.left,ev.clientY-r.top);return {x:1350*Math.max(0,Math.min(1,(ev.clientX-r.left)/r.width))-675,y:450-900*Math.max(0,Math.min(1,(ev.clientY-r.top)/r.height))};};
    function record(){
      const t=now()-origin,last=points.at(-1);
      if(!valid()||!Number.isFinite(t)||t<last.t-0.001||points.length>=60000){reset('播放位置回退、目标改变或录制过长，请重录');return false;}
      if(t>last.t)points.push({...latest,t});return true;
    }
    function tick(){if(pointer===null)return;if(music&&owned){if(!record())return;if(!e.audio.playing){finish();return;}}paint();frame=requestAnimationFrame(tick);}
    canvas.onpointerdown=async ev=>{
      if((preview&&!armed)||ev.button!==0||pointer!==null||points.length||e.playback?.pending)return;
      try{
        if(!valid())throw Error('请重新打开录制工具');
        const a=readBeat('a');if(!(a>=0))throw Error('开始拍不能小于零');
        pointer=ev.pointerId;canvas.setPointerCapture(pointer);latest=position(ev);points=[{...latest,t:0}];status.textContent='录制中 · 松开结束';
        const id=++token;
        if(music){
          const seconds=tempo.seconds(a,factor),audio=seconds+Number(chart.META.offset??0)/1000;
          if(!(audio>=0&&audio<e.audio.duration))throw Error('开始拍不在音乐范围内');
          e.seek(seconds);origin=a;owned=true;await e.play();
          if(id!==token){if(!owned&&s===e.session&&e.audio.playing)e.pause();return;}
          if(!e.audio.playing)throw Error('音乐未开始播放，请检查音频');
        }
        tick();
      }catch(err){if(!dead)reset(err.message);}
    };
    canvas.onpointermove=ev=>{
      if(ev.pointerId!==pointer)return;latest=position(ev);if(music)return;
      if(straight)points.pop();straight=!!ev[key.toLowerCase()+'Key'];
      if(straight)points.at(-1).corner=true;
      points.push({...latest,corner:straight});if(points.length>60000)reset('路径过长，请重绘');
    };
    function finish(){stop();arm(false);refresh();}
    canvas.onpointerup=ev=>{if(ev.pointerId!==pointer)return;canvas.onpointermove(ev);if(pointer===null)return;if(music&&(!owned||!record()))return;finish();};
    canvas.onpointercancel=canvas.onlostpointercapture=ev=>{if(pointer===ev.pointerId)reset('录制中断，请重绘');};
    dialog.onkeydown=ev=>{ev.stopPropagation();if(ev.key==='Escape'){ev.preventDefault();close();}};
    document.body.append(dialog);
    if(preview){
      canvas.parentElement.remove();canvas.tabIndex=-1;canvas.dataset.modInteractive='true';
      canvas.style.cssText='position:fixed;z-index:10001;background:transparent;cursor:crosshair;touch-action:none;pointer-events:none;outline:none';
      canvas.onwheel=ev=>{ev.stopPropagation();ev.preventDefault();};document.body.append(canvas);
      dialog.dataset.modInteractive='true';dialog.style.cssText='position:fixed;inset:12px 12px auto auto;width:270px;z-index:10002;margin:0;max-height:90vh';
      startButton.disabled=true;startButton.onclick=()=>{reset();arm(true);};
      dialog.querySelector('aside').prepend(startButton);
      dialog.classList.add('trace-tools');
      dialog.querySelector('style').textContent+=`
      .rpp-trace.trace-tools[open]{box-sizing:border-box;width:min(292px,calc(100vw - 16px))!important;max-height:calc(100vh - 20px)!important;padding:12px;border-radius:10px;background:#172127;box-shadow:0 8px 28px #0005;font:13px/1.45 system-ui,sans-serif;color:#edf5f6;overflow:auto}
      .trace-tools strong{display:flex;align-items:center;justify-content:space-between;cursor:move;touch-action:none;user-select:none;font-size:14px;position:sticky;top:-12px;background:#172127;z-index:2}
      .trace-tools section{margin:10px 0 0}.trace-tools.folded section,.trace-tools [hidden]{display:none!important}
      .trace-tools aside{display:grid;grid-template-columns:1fr;gap:7px;flex:1;min-width:0}.trace-tools label{color:#d3e0e5;min-height:26px}
      .trace-tools input:not([type=checkbox]),.trace-tools select{box-sizing:border-box;width:132px;max-width:55%;font:inherit;font-variant-numeric:tabular-nums;color:#f1f8f8;background:#0e171c;border:1px solid #46585f;border-radius:5px;height:29px;padding:3px 7px}
      .trace-tools input[type=checkbox]{accent-color:#81dfbb;width:16px;height:16px}.trace-tools button,.trace-tools button:last-child{border:0;border-radius:6px;padding:6px 10px;min-height:30px;font:inherit;color:#e3eeee;background:#304149;cursor:pointer}
      .trace-tools strong button:last-child{background:transparent;color:#bbcfd4;padding:3px 6px;font-size:12px}.trace-tools button:hover{filter:brightness(1.18)}.trace-tools :focus-visible{outline:2px solid #9ae9ce;outline-offset:2px}
      .trace-tools aside>button,.trace-tools footer #apply{background:#8be3bc;color:#09291f;font-weight:650;min-height:34px;flex:1}.trace-tools button:disabled{opacity:.5;cursor:default}
      .trace-tools output{min-height:0;font-size:12px;color:#b5cec9;padding:3px 0;overflow-wrap:anywhere}.trace-tools footer{display:flex;gap:6px}.trace-tools label:has(#compare),.trace-tools label:has(#density){border-top:1px solid #36464d;padding-top:8px;margin-top:3px}
      .rpp-trace-hud{position:fixed;transform:translateX(-50%);padding:6px 12px;background:#101a20ed;color:#ecf7f6;pointer-events:none;z-index:10003;border-radius:6px;font:13px/1.5 system-ui,sans-serif;white-space:nowrap}.rpp-trace-hud::before{content:'●';color:#87e3bb;margin-right:7px}`;
      hud=document.createElement('div');hud.className='rpp-trace-hud';hud.hidden=true;hud.setAttribute('role','status');document.body.append(hud);
      const hint=()=>{hud.textContent=(pointer===null?'拖动开始':'松开结束')+(music?'':' · '+key+' 直线')+' · Esc 返回';};hint();
      canvas.addEventListener('pointerdown',hint);startButton.addEventListener('click',hint);
      const header=dialog.querySelector('strong'),fold=document.createElement('button');header.append(fold);
      const fit=()=>{const r=dialog.getBoundingClientRect();dialog.style.right='auto';dialog.style.left=Math.max(6,Math.min(r.left,innerWidth-r.width-8))+'px';dialog.style.top=Math.max(6,Math.min(r.top,innerHeight-r.height-8))+'px';};
      const collapse=v=>{dialog.classList.toggle('folded',v);fold.textContent=v?'展开':'收起';fold.setAttribute('aria-expanded',String(!v));};collapse(false);fold.onclick=()=>collapse(!dialog.classList.contains('folded'));
      let drag;header.onpointerdown=ev=>{if(ev.target===fold||ev.button!==0)return;const r=dialog.getBoundingClientRect();drag=[ev.clientX-r.left,ev.clientY-r.top];header.setPointerCapture(ev.pointerId);};
      header.onpointermove=ev=>{if(!drag)return;dialog.style.left=(ev.clientX-drag[0])+'px';dialog.style.top=(ev.clientY-drag[1])+'px';fit();};header.onlostpointercapture=()=>{drag=null;};
      watchSize=new ResizeObserver(()=>{if(!dead&&!armed)fit();});watchSize.observe(dialog);watchSize.observe(document.documentElement);
      layout=()=>{const ready=points.length>1;startButton.hidden=ready;q('reset').hidden=q('apply').hidden=!ready;
        for(const id of ['density','radius','compare','rotate','ease'])q(id).parentElement.hidden=!ready;
        q('offset').parentElement.hidden=!ready||!q('rotate').checked;q('b').parentElement.hidden=music&&!ready;
        if(!ready){status.textContent='先调整 Freecam 视角，再开始录制。';startButton.style.order='2';}q('exit').textContent=ready?'取消':'关闭';
      };
      dialog.setAttribute('open','');window.addEventListener('keydown',escape,true);sync();
    }else dialog.showModal();refresh();
  }
  const buttons=['手绘轨迹','跟音乐录制'].map((name,i)=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=()=>open(!!i);return b;});
  const skin=document.createElement('style');
  skin.textContent=`
  html[data-editor-skin="rpe-classic"] .rpp-trace[open],html[data-editor-skin="rpe-classic"] .rpp-trace-hud{
    --trace-green:var(--accent,#00ff00);background:var(--panel,#161616);color:var(--text,#fff);border:1px solid var(--line,#787878);border-radius:0;box-shadow:none;font-family:inherit;font-size:clamp(12px,calc(14px * var(--rc-s,1)),18px)}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] strong{background:var(--panel,#161616);color:inherit;font-size:1.05em}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] :is(label,small){color:inherit;font:inherit}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] :is(button,input:not([type=checkbox]),select){background:var(--control,#222);color:var(--text,#fff);border:1px solid var(--line,#777);border-radius:0;box-shadow:none;font:inherit;min-height:28px}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] :is(aside>button,footer #apply){background:var(--trace-green);color:#101510;border-color:var(--trace-green);font-weight:600}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] input[type=checkbox]{accent-color:var(--trace-green)}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] output{color:inherit}
  html[data-editor-skin="rpe-classic"] .rpp-trace[open] :focus-visible{outline:2px solid var(--trace-green)}
  html[data-editor-skin="rpe-classic"] .rpp-trace-hud::before{color:var(--trace-green)}
  html[data-editor-skin="rpe-classic"] button[data-rpp-trace-entry]{border-radius:0;min-width:0;white-space:normal;font-family:inherit}`;
  document.head.append(skin);
  buttons.forEach((b,i)=>{b.id=i?'rpp-trace-music':'rpp-trace-hand';b.dataset.rppTraceEntry='';b.title=b.textContent;});
  let disposed=false;
  const mount=()=>{if(disposed)return;const target=document.getElementById('curve-trajectory');if(target?.isConnected)target.after(...buttons.filter(b=>!b.isConnected));};
  document.addEventListener('rpen-editor-skin-changed',mount);mount();
  return ()=>{disposed=true;document.removeEventListener('rpen-editor-skin-changed',mount);skin.remove();closeActive?.();buttons.forEach(b=>b.remove());};
}
