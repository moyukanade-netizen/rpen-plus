export function formatBpmResult(result,round=true){
 const format=value=>round?Math.round(value):Math.round(value*10)/10;
 if(!result||!Number.isFinite(result.bpm)||result.bpm<=0)throw Error("测速失败：未能识别出有效的 BPM 候选值");
 const bpm=format(result.bpm),candidates=[];
 for(const entry of [bpm,...(Array.isArray(result.candidates)?result.candidates:[])]){
  const raw=typeof entry==='number'?entry:entry?.bpm;
  if(!Number.isFinite(raw)||raw<=0)continue;
  const value=format(raw);if(!candidates.some(existing=>Math.abs(existing-value)<1))candidates.push(value);
 }
 return{bpm,candidates};
}
