import {pulseTrack,flux} from './pulse-track.mjs';
import {estimateBeatOffset} from './bpm.mjs';

// A beat phase identifies a whole family of equivalent origins.
export function nearOrigin(ms,bpm,original=0){
  const period=60000/bpm;
  if(![ms,original,period].every(Number.isFinite)||period<=0)throw Error('偏移或 BPM 无效');
  return Math.round(ms-Math.round((ms-original)/period)*period);
}
const same=(a,b)=>Math.abs(a-b)<=Math.max(1.2,.018*Math.min(a,b));
const median=list=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)];

export async function findSegments({samples,sampleRate,min,max,original=0,round=true,measure,progress=()=>{},signal}){
  const duration=samples.length/sampleRate,window=Math.min(10,duration),step=2;
  if(duration<6)throw Error('音频太短，至少需要 6 秒');
  const groups=[],peaks=[],hints=[];
  for(let i=0;;i++){
    if(signal?.aborted)throw new DOMException('取消','AbortError');
    const t=Math.min(i*step,duration-window),end=t+window;
    const r=await measure(samples.subarray(Math.round(t*sampleRate),Math.round(end*sampleRate)));
    progress(end/duration);
    if(r?.phaseData?.length>=8&&r.bpm>=min&&r.bpm<=max){
      const middle=t+window/2;
      // Prefer the tactus when a dense subdivision also has a well-supported half-tempo candidate.
      const half=r.candidates?.find(b=>Math.abs(b-r.bpm/2)<2);
      const tempo=r.bpm>250&&half>=min&&r.phaseData.length>window*r.bpm/35 ? r.bpm/2:r.bpm;
      hints.push({at:middle,bpm:tempo});
      for(let j=0;j<r.phaseData.length;j+=2){
        const at=t+r.phaseData[j];
        if(at>(peaks.at(-1)?.time??-1)+.025)peaks.push({time:at,w:r.phaseData[j+1]});
      }
      let group=groups.at(-1);
      if(!group||!same(group.bpm,tempo)||middle-group.last>step*2){
        group={first:middle,values:[],phase:r.phaseData,t};groups.push(group);
      }
      group.last=middle;group.values.push(tempo);group.bpm=median(group.values);
    }
    if(t>=duration-window)break;
  }
  let track;
  if(duration>=12&&peaks.length>duration*4&&duration<1200){
    const envelope=flux(samples,sampleRate);
    track=pulseTrack(envelope,min,max,hints);
    let detail;
    // Keep stable long-window anchors. Recover short changes in the gaps between them.
    const anchors=groups.filter(g=>g.values.length>=3);
    if(anchors.length){
      const recovered=[];
      for(let i=0;i<=anchors.length;i++){
        const a=anchors[i-1],b=anchors[i],start=a?a.last+1:0,end=b?b.first-1:duration;
        if((!a||!b)&&end-start<9||end-start<4||a&&b&&same(a.bpm,b.bpm)&&end-start<10)continue;
        // A second subdivision model is only eligible for sustained ramps.
        let ramp=null;
        if(a&&b&&b.bpm>a.bpm&&end-start>=8){
          detail??=pulseTrack(envelope,min,max,hints,true);
          let previous=a.bpm;const path=[];
          for(let k=Math.round(start*4);k<Math.round(end*4);k++){
            const raw=detail[k];const choices=[raw,raw*2,raw/2].filter(v=>v>=min&&v<=max);
            previous=choices.sort((x,y)=>Math.abs(Math.log(x/previous))-Math.abs(Math.log(y/previous)))[0];path.push(previous);
          }
          let rising=0;
          for(let k=4;k<path.length;k++)if(path[k]>path[k-4]*1.012)rising++;
          if(rising>path.length*.42&&Math.max(...path)>a.bpm*1.35)ramp=path;
        }
        let lastTempo=a?.bpm;
        for(let at=start+.375;at<end-.2;at+=.5){
          const section=track.slice(Math.max(0,Math.round((at-.25)*4)),Math.round((at+.5)*4));
          if(!section.length||!peaks.some(p=>Math.abs(p.time-at)<.9))continue;
          let bpm=median(section);
          if(ramp)bpm=median(ramp.slice(Math.max(0,Math.round((at-start)*4)-1),Math.round((at-start)*4)+2));
          if(!ramp&&lastTempo&&a&&b&&b.bpm>a.bpm&&end-start>=6){
            const ratio=bpm/lastTempo;
            if(ratio>.43&&ratio<.59&&bpm*2<=max)bpm*=2;
            else if(ratio>1.75&&ratio<2.26&&bpm/2>=min)bpm/=2;
          }
          lastTempo=bpm;
          if(a&&b&&same(a.bpm,b.bpm)&&Math.abs(Math.log2(bpm/a.bpm))>.85&&Math.abs(Math.log2(bpm/a.bpm))<1.15)continue;
          if(a&&same(a.bpm,bpm)&&at-start<2||b&&same(b.bpm,bpm)&&end-at<2)continue;
          const local=peaks.filter(p=>p.time>=at-.75&&p.time<at+.75);
          if(local.length<4)continue;
          recovered.push({first:at,last:at,bpm,values:[bpm,bpm],phase:new Float32Array(local.flatMap(p=>[p.time,p.w])),t:0,short:true});
        }
      }
      if(recovered.length){groups.splice(0,groups.length,...anchors,...recovered);groups.sort((a,b)=>a.first-b.first);}
    }
  }
  // Suppress isolated one-frame estimates, retaining coherent ramps.
  for(let i=1;i<groups.length-1;i++){
    const g=groups[i],a=groups[i-1],b=groups[i+1];
    if(!g.short)continue;
    if(same(a.bpm,b.bpm)&&!same(g.bpm,a.bpm)){g.bpm=a.bpm;g.values=[a.bpm];}
    else if(Math.abs(g.bpm-a.bpm)>g.bpm*.15&&Math.abs(g.bpm-b.bpm)>g.bpm*.15)g.values=[];
  }
  const stable=[];
  for(const g of groups){
    if(g.values.length<2&&groups.length>1)continue;
    const prev=stable.at(-1);
    if(prev&&same(prev.bpm,g.bpm)){prev.values.push(...g.values);prev.last=g.last;prev.bpm=median(prev.values);}
    else stable.push(g);
  }
  if(!stable.length)throw Error('没有找到稳定的速度段，请调整 BPM 范围');
  for(const g of stable)g.bpm=Math.max(min,Math.min(max,round?(g.short||g.values.length>=5&&Math.abs(g.bpm-Math.round(g.bpm))>.35?Math.round(g.bpm*2)/2:Math.round(g.bpm)):Number(g.bpm.toFixed(3))));
  const first=stable[0],phase=estimateBeatOffset(first.phase,first.bpm);
  let offset=phase?nearOrigin(first.t*1000+phase.offsetMs,first.bpm,original):Math.round(original);
  let phaseOK=!!phase;
  if(!phase){
    const p=60/first.bpm;let x=0,y=0,w=0;
    for(const peak of peaks){if(peak.time>first.last+3)break;const a=2*Math.PI*peak.time/p;x+=peak.w*Math.cos(a);y+=peak.w*Math.sin(a);w+=peak.w;}
    if(w>0&&Math.hypot(x,y)>.12*w){offset=nearOrigin(1000*p*Math.atan2(y,x)/(2*Math.PI),first.bpm,original);phaseOK=true;}
  }
  const rows=[{beat:0,bpm:first.bpm}];let origin=offset/1000;
  for(let i=1;i<stable.length;i++){
    const g=stable[i],prev=stable[i-1];let mid=(prev.last+g.first)/2;
    let transition=false;
    if(track&&!g.short&&!prev.short&&g.first-prev.last<12){
      const from=Math.max(0,Math.floor((mid-5)*4)),to=Math.min(track.length,Math.ceil((mid+5)*4));
      const cost=(value,bpm)=>Math.min(.1,Math.abs(Math.log(value/bpm)));
      let best=Infinity,frame=0;
      for(let cut=from+4;cut<to-4;cut++){
        let loss=0;for(let k=from;k<to;k++)loss+=cost(track[k],k<cut?prev.bpm:g.bpm);
        if(loss<best){best=loss;frame=cut;}
      }
      if(frame&&best/(to-from)<.023){mid=frame/4;transition=true;}
    }
    const left=60/rows.at(-1).bpm,right=60/g.bpm;
    const rapid=!!(g.short||prev.short);
    const nearby=peaks.filter(p=>Math.abs(p.time-mid)<(rapid?1.2:7));
    // Compare the onset-to-grid residual on both sides of each possible downbeat.
    let best=Infinity,beats=0;
    for(let k=Math.max(rapid ? .5:1,Math.floor((mid-origin-4)/left));k<=(mid-origin+4)/left;k+=rapid ? .5:1){
      const cut=origin+k*left;
      if(cut>duration||cut>=g.last+(g.short ? .26:0))continue;
      let loss=(rapid?1.6:transition ? .4:.015)*Math.abs(cut-mid);
      for(const p of nearby){const u=(p.time-cut)/(p.time<cut?left:right);loss+=p.w*(rapid ? .5:1)*Math.min(.25,Math.abs(u-Math.round(u)));}
      if(loss<best){best=loss;beats=k;}
    }
    if(!beats)continue;
    origin+=beats*left;rows.push({beat:rows.at(-1).beat+beats,bpm:g.bpm});
  }
  return {rows:rows.filter((row,i)=>!i||row.bpm!==rows[i-1].bpm),offset,hasPhase:phaseOK};
}
