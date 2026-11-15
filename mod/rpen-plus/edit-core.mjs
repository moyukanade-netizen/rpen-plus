const gcd=(a,b)=>{a=a<0n?-a:a;b=b<0n?-b:b;while(b){[a,b]=[b,a%b];}return a||1n;};
const reduce=(n,d)=>{if(d===0n)throw Error("拍数分母不能为 0");if(d<0n){n=-n;d=-d;}const g=gcd(n,d);return[n/g,d/g];};
export function fraction(beat){if(!Array.isArray(beat)||beat.length!==3||!beat.every(Number.isSafeInteger)||beat[2]<=0)throw Error("拍数格式无效，须为整数三元组");return reduce(BigInt(beat[0])*BigInt(beat[2])+BigInt(beat[1]),BigInt(beat[2]));}
export function addFraction(a,b){return reduce(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);}
export function beatFromFraction([n,d]){let whole=n/d,remainder=n%d;if(remainder<0n){whole--;remainder+=d;}const out=[Number(whole),Number(remainder),Number(d)];if(!out.every(Number.isSafeInteger))throw Error("拍数分母过大，超出可保存的精度范围");return out;}
export function parseStep(text){const match=/^\s*(\d+)(?:\s*\/\s*(\d+))?\s*$/.exec(String(text));if(!match)throw Error("步长格式应为正数或正分数（如 1/16、1/10000）");const r=reduce(BigInt(match[1]),BigInt(match[2]||1));if(r[0]<=0n)throw Error("步长必须大于 0");return r;}
function selectedEntries(chart,entries){const seen=new Set();return entries.map(e=>{const key=e.lineIndex+':'+e.index;if(seen.has(key))return null;seen.add(key);const note=chart.judgeLineList?.[e.lineIndex]?.notes?.[e.index];if(!note)throw Error('选区已变化，请重新选择');return{...e,note};}).filter(Boolean);}
function replaceNotes(chart,replacements){if(!replacements.size)return chart;const judgeLineList=chart.judgeLineList.map((line,l)=>{const changes=replacements.get(l);return changes?{...line,notes:line.notes.map((note,i)=>changes.get(i)??note)}:line;});return{...chart,judgeLineList};}
function put(map,line,index,note){if(!map.has(line))map.set(line,new Map());map.get(line).set(index,note);}
export function removeSelectedChords(chart,entries,stepText='1/10000'){
 const step=parseStep(stepText),groups=new Map(),replacements=new Map();let moved=0,groupCount=0;
 for(const entry of selectedEntries(chart,entries)){const[n,d]=fraction(entry.note.startTime),key=n+'/'+d;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(entry);}
 for(const group of groups.values()){
  if(group.length<2)continue;groupCount++;
  group.sort((a,b)=>(a.note.positionX||0)-(b.note.positionX||0)||a.lineIndex-b.lineIndex||a.index-b.index);
  for(let i=1;i<group.length;i++){const e=group[i],delta=[step[0]*BigInt(i),step[1]];const startTime=beatFromFraction(addFraction(fraction(e.note.startTime),delta));const endTime=beatFromFraction(addFraction(fraction(e.note.endTime??e.note.startTime),delta));put(replacements,e.lineIndex,e.index,{...e.note,startTime,endTime});moved++;}
 }
 return{chart:replaceNotes(chart,replacements),moved,groups:groupCount};
}
export function convertSelectedToHold(chart,entries,lengthText='1'){
 const length=parseStep(lengthText),replacements=new Map();let converted=0;
 for(const e of selectedEntries(chart,entries)){const endTime=beatFromFraction(addFraction(fraction(e.note.startTime),length));put(replacements,e.lineIndex,e.index,{...e.note,type:2,endTime});converted++;}
 return{chart:replaceNotes(chart,replacements),converted};
}
export function bindParents(chart,lineIndices,parent){
 const lines=chart.judgeLineList;if(!Number.isInteger(parent)||parent< -1||parent>=lines.length)throw Error("父线线号无效");const chosen=new Set(lineIndices);for(const i of chosen)if(!Number.isInteger(i)||i<0||i>=lines.length)throw Error("目标子线线号无效");
 const parents=lines.map((line,i)=>chosen.has(i)?parent:(line.father??-1));
 const done=new Set();for(let i=0;i<lines.length;i++){let at=i;const path=new Set();while(at!==-1&&!done.has(at)){if(!Number.isInteger(at)||at<0||at>=lines.length)throw Error("谱面中已有父线线号无效");if(path.has(at))throw Error("不能将判定线绑定为自身或形成父子循环");path.add(at);at=parents[at];}for(const p of path)done.add(p);}
 return{...chart,judgeLineList:lines.map((line,i)=>chosen.has(i)?{...line,father:parent}:line)};
}
