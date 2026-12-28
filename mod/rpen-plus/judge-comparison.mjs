import {scan} from './judge-scan.mjs';

export function installComparison(api){
  const e=api.editor,entry=document.createElement('button'),panel=document.createElement('dialog');
  entry.type='button';entry.id='rpp-judge-compare';entry.textContent='无理检测（实验性）';
  panel.className='rpp-compare';panel.dataset.modInteractive='true';
  panel.innerHTML=`<style>
    .rpp-compare{width:min(900px,94vw);max-height:88vh;box-sizing:border-box;background:var(--panel,#1b2227);color:var(--text,#edf3f5);border:1px solid var(--line,#637279);padding:16px;font-size:14px;line-height:1.55;font-variant-numeric:tabular-nums}
    .rpp-compare header,.rpp-compare .options{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
    .rpp-compare strong{margin-right:auto;font-size:17px}.rpp-compare input[type=number]{width:72px}.rpp-compare article{max-height:49vh;overflow:auto}
    .rpp-compare table{border-collapse:collapse;width:100%;text-align:left;font-size:13px}.rpp-compare :is(th,td){padding:8px;border-bottom:1px solid var(--line,#475359)}
    .rpp-compare th{position:sticky;top:0;background:var(--panel,#1b2227)}.rpp-compare tr:hover{background:var(--hover,#304148)}
    .rpp-compare output{display:block;margin:10px 0}.rpp-compare details{font-size:13px;line-height:1.6}.rpp-compare summary{cursor:pointer}.rpp-compare [hidden]{display:none!important}
  </style><header><strong>无理检测（实验性）</strong><button class=close>关闭</button></header>
  <div class=options><label>屏幕比例 <select><option>16:9</option><option>4:3</option><option>3:2</option><option>19.5:9</option><option>20:9</option></select></label>
  <label>官方假设半宽 <input type=number min=1 max=675 value=96> / 1350</label>
  <button class=run>开始检测</button><label><input type=checkbox> 只看差异</label></div>
  <details><summary>判定依据与限制 · 仅作风险筛查</summary>
  Phigros 普通模式按社区资料估算，96 为试算值，不是官方公布半宽。假设前一 Drag / Flick 尚未命中，领先至少 10 ms 时可能保护后键。<br>
  Phira 触屏按 e62a04f 的距离、时间与 judgeArea 比较。两端共用 RPEN 判定线变换，不模拟特殊镜头、持续按住或完整手序。<br>
  出屏按正拍及前后 160 ms 每 5 ms 采样。抢判只检查前键正拍、两键均待判、落指在各自重叠区中心的情况。结果不代表必定漏判。</details>
  <output role=status></output><article><table><thead><tr><th>谱面时间 / 线号 / Note</th><th>检查项</th><th>Phigros（推测）</th><th>Phira（模拟）</th><th>跳转</th></tr></thead><tbody></tbody></table></article><button class=more>加载更多</button>`;
  const q=s=>panel.querySelector(s),status=q('output'),body=q('tbody'),run=q('.run'),more=q('.more');
  const half=q('[type=number]'),only=q('[type=checkbox]'),ratio=q('select');
  let token=0,result,chart,filtered=[],count=0;
  function reset(){token++;result=null;filtered=[];body.replaceChildren();more.hidden=true;run.disabled=false;status.textContent='选择比例后开始检测。不会修改谱面。';}
  const label=n=>`线 ${n.line} ${['','Tap','Hold','Flick','Drag'][n.type]} #${n.index}`;
  function append(){
    const end=Math.min(filtered.length,count+100);
    for(;count<end;count++){
      const {a,b,kind,left,right,ms}=filtered[count],row=body.insertRow();
      row.insertCell().textContent=`${a.t.toFixed(3)} s · ${label(a)}`+(b?` → ${label(b)}`:'');
      row.insertCell().textContent=kind+(b?` · ${ms.toFixed(1)} ms`:'');
      row.insertCell().textContent=left;row.insertCell().textContent=right;
      const jump=document.createElement('button');jump.textContent='定位';row.insertCell().append(jump);
      jump.onclick=()=>{if(chart!==e.chart||e.home){reset();status.textContent='谱面已变更，请重新检测';return;}panel.close();e.seek(a.t);};
    }
    more.hidden=count===filtered.length;
  }
  function render(){
    if(!result)return;body.replaceChildren();count=0;
    filtered=result.rows.filter(r=>!only.checked||r.left!==r.right);
    status.textContent=`${result.truncated?'已达检测上限，结果不完整。':''}显示 ${filtered.length} / ${result.rows.length} 项风险或差异`;append();
  }
  run.onclick=async()=>{
    reset();const id=token;chart=e.chart;run.disabled=true;status.textContent='正在对比两端判定…';
    const [x,y]=ratio.value.split(':').map(Number);
    try{
      const data=await scan(chart,x/y,half.valueAsNumber,()=>token===id);
      if(token!==id)return;
      if(chart!==e.chart)throw Error('谱面已变更，请重新检测');
      result=data;render();
    }catch(err){if(token===id)status.textContent=err.message;}finally{if(token===id)run.disabled=false;}
  };
  ratio.onchange=half.oninput=reset;only.onchange=render;more.onclick=append;
  q('.close').onclick=()=>panel.close();panel.onclose=reset;
  entry.onclick=()=>{
    if(!e.hasDocument||e.home||e.session?.largeDocument)return api.notify('请打开普通谱面后检测','warning');
    if(!panel.open){reset();panel.showModal();}
  };
  const mount=()=>{const anchor=document.getElementById('diagnose');if(anchor&&!entry.isConnected)anchor.after(entry);};
  document.body.append(panel);mount();document.addEventListener('rpen-editor-skin-changed',mount);
  return ()=>{reset();document.removeEventListener('rpen-editor-skin-changed',mount);entry.remove();panel.remove();};
}
