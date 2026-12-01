import { LineRuntime, SceneRuntime } from '@rpen/core/scene.mjs';

const MIN_LINES = 512;
const native = {
  sample: SceneRuntime.prototype.sample,
  sampler: SceneRuntime.prototype.sampler,
  compile: SceneRuntime.prototype.compile,
  state: LineRuntime.prototype.state,
  value: LineRuntime.prototype.value,
  floor: LineRuntime.prototype.floor,
};

// A traversal plan has two operation types: sample a state (index), or
// compose an already-sampled state with its resolved parent (~index).
// Build it without sampling events: native must handle cyclic graphs before
// a fast attempt can move any track cursor. The plan is revalidated against
// live runtime lines and raw father values, including in-place reparenting.
function buildPlan(lines) {
  const count=lines.length, fathers=new Array(count), refs=new Array(count), parents=new Int32Array(count);
  let hasParent=false;
  for(let i=0;i<count;i++){
    const line=lines[i].line, father=line.father;
    refs[i]=line;fathers[i]=father;
    if(father!=null&&!['number','string','boolean','bigint'].includes(typeof father))return null;
    const index=father===null||father===undefined||father===''?-1:(Number.isInteger(father)?father:Number(father));
    parents[i]=Number.isInteger(index)&&index>=0&&index<count?index:-1;
    hasParent ||= parents[i]!==-1;
  }
  if(!hasParent)return{refs,fathers};
  const mark=new Uint8Array(count),stack=new Int32Array(count),ops=[];
  for(let i=0;i<count;i++){
    if(mark[i])continue;
    let next=i,depth=0;
    while(next!==-1&&!mark[next]){
      mark[next]=1;ops.push(next);stack[depth++]=next;next=parents[next];
    }
    if(next!==-1&&mark[next]===1)return{refs,fathers,cycle:true};
    while(depth){const index=stack[--depth];if(parents[index]!==-1)ops.push(~index);mark[index]=2;}
  }
  return {refs,fathers,parents,ops:Int32Array.from(ops)};
}

function stateAt(runtime, seconds, scale, sampleLine){
  const state=sampleLine?sampleLine(runtime,seconds):runtime.state(seconds);
  state.x*=scale.x;state.y*=scale.y;
  return state;
}

function compose(local,ancestor,line,chart){
  const angle=-ancestor.rotation*Math.PI/180;
  const x=local.x,y=local.y,cosine=Math.cos(angle),sine=Math.sin(angle);
  local.x=ancestor.x+x*cosine-y*sine;
  local.y=ancestor.y+x*sine+y*cosine;
  local.rotation+=line.rotateWithFather===undefined?((chart.META.RPEVersion??0)>=163?ancestor.rotation:0):(line.rotateWithFather?ancestor.rotation:0);
}

const UNIT=Object.freeze({x:1,y:1});
export function installDenseScene(api,{sampleLine,enabled}={}){
  const preview=api.editor?.preview, scene=preview?.scene;
  const counts={fast:0,native:0};
  const stats=()=>({...counts});
  const noop=Object.assign(()=>{}, {stats});
  if(!scene||typeof api.patch!=='function'||Object.getPrototypeOf(scene)!==SceneRuntime.prototype||typeof scene.sample!=='function')return noop;
  let source,plan;
  const off=api.patch(scene,'sample',original=>function denseSample(seconds,scale=UNIT){
    const slow=()=>{counts.native++;return original.apply(this,arguments);};
    const lines=scene.lines;
    if(enabled&&!enabled()||this!==scene||preview.scene!==scene||scene.sample!==denseSample||original!==native.sample||scene.sampler!==native.sampler||scene.compile!==native.compile||
      !Array.isArray(lines)||lines.length<MIN_LINES||typeof seconds!=='number'||!scale||typeof scale.x!=='number'||typeof scale.y!=='number')return slow();
    let rebuild=source!==lines||!plan||plan.refs.length!==lines.length;
    for(let i=0;i<lines.length;i++){
      const r=lines[i];
      if(!r||r.state!==native.state||r.value!==native.value||r.floor!==native.floor||!r.line)return slow();
      if(!rebuild&&(plan.refs[i]!==r.line||!Object.is(plan.fathers[i],r.line.father)))rebuild=true;
    }
    if(rebuild){source=lines;plan=buildPlan(lines);}
    if(!plan||plan.cycle)return slow();
    const out=new Array(lines.length);
    if(!plan.ops){
      for(let i=0;i<lines.length;i++)out[i]=stateAt(lines[i],seconds,scale,sampleLine);
    }else{
      for(let i=0;i<plan.ops.length;i++){
        const op=plan.ops[i];
        if(op>=0)out[op]=stateAt(lines[op],seconds,scale,sampleLine);
        else{const index=~op;compose(out[index],out[plan.parents[index]],plan.refs[index],scene.chart);}
      }
    }
    counts.fast++;
    return out;
  });
  return Object.assign(()=>{off();plan=source=undefined;},{stats});
}
