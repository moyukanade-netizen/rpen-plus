// Local onset strength: three bands, with adaptive compression to avoid loudness bias.
export function flux(samples,sampleRate){
  const hz=500,env=new Float32Array(Math.floor(samples.length*hz/sampleRate));
  let low=0,mid=0;const slow=1-Math.exp(-2*Math.PI*160/sampleRate),fast=1-Math.exp(-2*Math.PI*2100/sampleRate);
  const baseline=[0,0,0],previous=[0,0,0];let pos=0;
  for(let i=0;i<env.length;i++){
    let a=0,b=0,c=0;const end=Math.floor((i+1)*sampleRate/hz);
    for(;pos<end;pos++){
      const x=samples[pos];low+=slow*(x-low);mid+=fast*(x-mid);
      a+=Math.abs(low);b+=Math.abs(mid-low);c+=Math.abs(x-mid);
    }
    const values=[a,b,c];
    for(let j=0;j<3;j++){
      const y=Math.log1p(30*values[j]);previous[j]+=.55*(y-previous[j]);
      env[i]+=Math.max(0,previous[j]-baseline[j]);baseline[j]+=.15*(previous[j]-baseline[j]);
    }
  }
  return env;
}

// Phase-independent pulse evidence at multiple subdivision levels. A continuous
// path can accelerate past the usual tactus range without folding at its edge.
export function pulseTrack(env,min,max,hints,fine=false){
  const hz=500,lo=Math.ceil(min),hi=Math.floor(max),n=hi-lo+1;
  const path=[],scores=new Float64Array(n),scratch=new Float64Array(n);
  const lagMax=Math.ceil(hz*60/lo)+3;
  const signal=new Float32Array(env.length);let mean=0;
  for(let i=0;i<env.length;i++){mean+=.004*(env[i]-mean);signal[i]=Math.min(5,env[i]/(.06+mean))-1;}
  for(let center=0;center<env.length;center+=125){
    const back=new Uint16Array(n),corr=new Float32Array(lagMax);
    const start=Math.max(0,center-460),end=Math.min(env.length,center+460);
    for(let lag=1;lag<lagMax;lag++){
      let ab=0,aa=.001,bb=.001;
      const shift=lag>>1;
      for(let i=Math.max(0,start-shift);i<Math.min(end-shift,signal.length-lag);i+=2){
        const a=signal[i],b=signal[i+lag];aa+=a*a;bb+=b*b;ab+=a*b;
      }
      corr[lag]=ab/Math.sqrt(aa*bb);
    }
    const at=x=>{const j=Math.floor(x);return Math.max(0,(corr[j]||0)*(1-x+j)+(corr[j+1]||0)*(x-j));};
    let best=0;for(let j=1;j<n;j++)if(scores[j]>scores[best])best=j;
    for(let j=0;j<n;j++){
      back[j]=j;scratch[j]=scores[j];
      if(j&&scratch[j-1]-3/(lo+j)>scratch[j]){scratch[j]=scratch[j-1]-3/(lo+j);back[j]=back[j-1];}
    }
    for(let j=n-2;j>=0;j--)if(scratch[j+1]-3/(lo+j)>scratch[j]){scratch[j]=scratch[j+1]-3/(lo+j);back[j]=back[j+1];}
    const top=scores[best],hint=hints[Math.round((center/hz-5)/2)];
    for(let j=0;j<n;j++){
      const b=lo+j,p=60*hz/b;
      if(scratch[j]<top-(fine?2.1:1.6)){scratch[j]=top-(fine?2.1:1.6);back[j]=best;}
      const base=at(p),half=at(p/2),quarter=at(p/4);
      let score=base+.44*half+.26*quarter+.16*at(p/3)+.09*at(p*2);
      if(fine){score+=.04*half+.08*quarter-.015*at(p*2);if(quarter>.18&&half>.18&&at(p/8)<quarter*.55)score+=.21*Math.min(quarter,half);}
      if(hint)score+=.08*Math.exp(-((b-hint.bpm)**2)/18);
      scores[j]=scratch[j]-top+score-.045*Math.abs(Math.log2(b/150));
    }
    path.push(back);
  }
  let j=scores.indexOf(Math.max(...scores));const track=[];
  for(let i=path.length-1;i>=0;i--){track[i]=lo+j;j=path[i][j];}return track;
}

