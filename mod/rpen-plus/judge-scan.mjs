import {TempoMap} from '@rpen/core/tempo.mjs';
import {SceneRuntime} from '@rpen/core/scene.mjs';
import {previewPositionScale} from '@rpen/core/editor-display.mjs';

// TeamFlos/phira e62a04f, prpr/src/{judge,core,parse/rpe}.rs. Normal speed, touch.
const limit=.21/(16/9)*2, base=.13175016;
const click=n=>n.type===1||n.type===2;
const dot=(s,p)=>s.x*p.x+s.y*p.y;
const distance=(s,p)=>Math.abs(dot(s,p)-s.d);
function key(s,p,ms){
  const dist=distance(s,p)/s.unit;
  if(dist>limit+1e-8)return Infinity;
  const dt=ms<0?Math.max(0,-ms-70):ms;
  if(dt>(s.type===1?220:160)+1e-6)return Infinity;
  return dt+(click(s)?0:160)+200*Math.max(0,dist/base-1);
}

// Clip the screen polygon by both sides of each judgement strip.
function intersect(screen,a,b,field){
  let poly=screen;
  for(const s of [a,b])for(const sign of [-1,1]){
    const next=[];let p=poly.at(-1);
    const gap=v=>sign*(dot(s,v)-s.d)-s[field];
    for(const q of poly){
      const x=gap(p),y=gap(q);
      if((x>0)!==(y>0))next.push({x:p.x+(q.x-p.x)*x/(x-y),y:p.y+(q.y-p.y)*x/(x-y)});
      if(y<=0)next.push(q);p=q;
    }
    if(!next.length)return null;poly=next;
  }
  return poly.reduce((p,q)=>({x:p.x+q.x/poly.length,y:p.y+q.y/poly.length}),{x:0,y:0});
}

export function comparePair(a,b,screen,ms){
  if(!click(b)||ms>220.00001)return null;
  const protect=!click(a);
  const official=ms<=(b.type===1?180:160)+1e-6&&intersect(screen,a,b,'official');
  const p=intersect(screen,a,b,'phira');
  if(!official&&!p)return null;
  // One new touch at A's scheduled time, both notes still pending.
  let left='无重叠候选',right=left;
  if(official)left=protect?(ms>=10?'可能保护后键':'保护未确认'):ms<1e-6?'同拍优先级未确认':'前键优先';
  if(p){
    const diff=key(a,p,0)-key(b,p,ms);
    right=Math.abs(diff)<1e-6?'同权，取决于顺序':diff<0?(protect?'前键拦截点击':'前键优先'):(ms>160?'后键可能 Bad':'后键优先');
  }
  return {kind:protect?'判定保护':'抢判风险',left,right};
}

export async function scan(chart,ratio,half,alive=()=>true){
  if(!(half>0&&half<=675&&ratio>0))throw Error('请检查比例和判定半宽');
  const tempo=new TempoMap(chart.BPMList),scene=new SceneRuntime();scene.compile(chart,tempo);
  const scale=previewPositionScale(ratio),w=Math.min(675,450*ratio),h=w/ratio;
  const screen=[{x:-w,y:-h},{x:w,y:-h},{x:w,y:h},{x:-w,y:h}];
  const notes=scene.lines.flatMap((line,id)=>line.hitTimes.filter(e=>!Number(e.note.isFake)&&Number.isFinite(e.start)).map(e=>({line:id,index:e.index,t:e.start,type:e.note.type,n:e.note})));
  notes.sort((a,b)=>a.t-b.t||Number(click(a))-Number(click(b)));
  function strip(a,sample){
    const state=sample(a.line),r=state.rotation*Math.PI/180,x=Math.cos(r),y=-Math.sin(r);
    const unit=w*(a.n.judgeArea??1);
    if(!(unit>0)||!Number.isFinite(unit))throw Error(`线 ${a.line} 的判定倍率无效`);
    const d=state.x*x+state.y*y+a.n.positionX*scale.x;
    if(!Number.isFinite(d))throw Error('无法计算判定线位置');
    return {x,y,d,type:a.type,unit,phira:unit*limit,official:half*scale.x,need:Math.max(0,Math.abs(d)-w*Math.abs(x)-h*Math.abs(y))};
  }
  const rows=[];let pairs=0;
  for(let i=0;i<notes.length;i++){
    if(i%64===0){await new Promise(resolve=>setTimeout(resolve,0));if(!alive())return null;}
    const a=notes[i],at=scene.sampler(a.t,scale),s=strip(a,at);
    if(s.need>Math.min(s.official,s.phira)){
      const seen={official:false,phira:false};
      for(let ms=-160;ms<=160;ms+=5){
        const v=strip(a,scene.sampler(a.t+ms/1000,scale));
        for(const k of Object.keys(seen))if(v.need<=v[k])seen[k]=true;
      }
      const state=k=>s.need<=s[k]?'正拍可达':seen[k]?'仅偏时可达':'采样内不可达';
      rows.push({a,kind:`出屏 · 至少半宽 ${(s.need/scale.x).toFixed(1)}`,left:state('official'),right:state('phira')});
    }
    for(let j=i+1;j<notes.length&&notes[j].t-a.t<=.22000001;j++){
      if(++pairs>500000||rows.length>=10000)return {rows,truncated:true};
      const b=notes[j];if(!click(b))continue;
      const ms=(b.t-a.t)*1000,res=comparePair(s,strip(b,at),screen,ms);
      if(res)rows.push({...res,a,b,ms});
    }
  }
  return {rows,truncated:false};
}
