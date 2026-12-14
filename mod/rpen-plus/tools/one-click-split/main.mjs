import { captureSelection } from '@rpen/application/batch-edit.mjs';
import { splitNotes, orderEntries } from './split.mjs';
// The host snapshots afterSelection inside commit, before the dialog closes.
export function commitSplit(session, nextChart) {
  const { chart, selection, multiLineSelection } = session;
  const before = session.selectionState?.();
  try {
    session.selection = new Set();
    if (multiLineSelection) session.multiLineSelection = new Map();
    if (session.commit('一键拆线', nextChart, before) === false) throw Error('未能应用拆线，谱面未修改。');
  } catch (error) {
    // A notification may throw after the chart has already changed.
    if (session.chart === chart) {
      session.selection = selection;
      if (multiLineSelection) session.multiLineSelection = multiLineSelection;
    }
    throw error;
  }
}

export function activate(api) {
  const editor=api.editor;
  let dialog=null,snapshot=null;
  const button=document.createElement('button');button.type='button';button.textContent='拆线';button.dataset.modInteractive='true';button.hidden=true;
  const menu=document.querySelector('#timeline-context-menu');if(!menu)throw Error("未找到音符时间轴右键菜单");api.mount(button,menu);
  const style=api.style('.split-lines-dialog{width:min(620px,90vw);max-height:85vh;overflow:auto;background:var(--rpen-surface,#242a32);color:var(--rpen-text,#edf3f8);border:1px solid #607080;border-radius:10px;padding:22px}.split-lines-dialog::backdrop{background:#0008}.split-lines-dialog label{display:flex;gap:12px;align-items:center;margin:14px 0}.split-lines-dialog label>span{min-width:100px}.split-lines-dialog select,.split-lines-dialog input{flex:1;min-width:0;padding:7px}.split-lines-dialog .split-targets{flex:1;min-width:0;max-height:220px;overflow:auto;border:1px solid #697787;border-radius:5px;padding:4px}.split-lines-dialog .split-targets label{display:flex;gap:8px;margin:0;padding:6px;cursor:pointer}.split-lines-dialog .split-targets label:has(input:checked){background:#39546d;border-radius:3px}.split-lines-dialog .split-targets input{flex:0 0 auto;width:17px;height:17px;padding:0;margin:0;accent-color:#89ccff}.split-lines-dialog .split-targets label>span{min-width:0;overflow-wrap:anywhere}.split-lines-dialog label[hidden]{display:none}.split-lines-dialog .split-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}.split-lines-dialog .split-hint{font-size:13px;line-height:1.7;opacity:.85}.split-lines-dialog .split-error{color:#ff9696;white-space:pre-wrap}');
  const capture=()=>{const s=captureSelection(editor.session);return{...s,notes:s.notes.slice().sort((a,b)=>a.lineIndex-b.lineIndex||a.index-b.index)};};
  const onContext=event=>{
    if(!editor.timeline.notesCanvas.contains(event.target)){button.hidden=true;return;}
    snapshot=capture();button.hidden=!snapshot.notes.length;
  };
  api.listen(window,'contextmenu',onContext,true);
  api.dispose(()=>dialog?.remove());
  const open=()=>{
    const chosen=snapshot??capture();if(!chosen.notes.length)return;menu.hidden=true;dialog?.remove();
    const chart=chosen.chart;dialog=document.createElement('dialog');dialog.className='split-lines-dialog';dialog.dataset.modInteractive='true';
    const title=document.createElement('h2');title.textContent='拆线';dialog.append(title);
    const count=document.createElement('p');count.textContent=`已选 ${chosen.notes.length} 个音符，来自 ${new Set(chosen.notes.map(n=>n.lineIndex)).size} 条线`;dialog.append(count);
    const field=(name,control)=>{const l=document.createElement('label'),s=document.createElement('span');s.textContent=name;l.append(s,control);dialog.append(l);return l;};
    const select=options=>{const c=document.createElement('select');for(const[v,text]of options)c.add(new Option(text,v));return c;};
    const mode=select([['normal','正常下落拆'],['bound','绑线拆']]);mode.dataset.field='mode';field('拆线方式',mode);
    const group=select([['individual','单独拆线'],['together','一起拆线']]);group.dataset.field='group';const groupField=field('分组',group);groupField.hidden=chosen.notes.length===1;
    const allocation=select([['smart','智能复用'],['cycle','循环分配（允许同时可见）']]);allocation.dataset.field='allocation';const allocationField=field('分配策略',allocation);
    const destination=select([['new','拆至新建线'],['existing','拆至已有线'],['mixed','混合：逐项指定目标']]);destination.dataset.field='destination';field('目标',destination);
    const sourceCount=new Set(chosen.notes.map(n=>n.lineIndex)).size, noteCount=chosen.notes.length;
    const newCount=document.createElement('input');newCount.type='number';newCount.min=String(sourceCount);newCount.max=String(noteCount);newCount.step='1';newCount.dataset.field='newLineCount';const newCountField=field('总新线数',newCount);
    const targets=document.createElement('div');targets.dataset.field='targets';targets.className='split-targets';for(const[lineIndex,line]of chart.judgeLineList.entries()){const row=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');input.type='radio';input.name='split-target-line';input.value=String(lineIndex);text.textContent=`线号 ${lineIndex} · ${line.Name||'未命名判定线'}`;row.append(input,text);targets.append(row);}const targetField=field('选择目标线',targets);
    const speedFit=document.createElement('input');speedFit.type='checkbox';speedFit.checked=true;speedFit.dataset.field='speedFit';speedFit.style.cssText='flex:0 0 auto;width:18px;height:18px;padding:0';const fitField=field('速度拟合',speedFit);
    const lead=document.createElement('input');lead.type='number';lead.min='0';lead.max='1024';lead.step='.25';lead.value=String(api.settings.get('lead-beats')??4);lead.dataset.field='lead';const leadField=field('提前下落拍数',lead);
    const reverseHold=document.createElement('input');reverseHold.type='checkbox';reverseHold.dataset.field='reverseHold';reverseHold.style.cssText='flex:0 0 auto;width:18px;height:18px;padding:0';const reverseField=field('Hold 一键倒置',reverseHold);
    const hint=document.createElement('p');hint.className='split-hint';dialog.append(hint);
    const error=document.createElement('p');error.className='split-error';dialog.append(error);
    const actions=document.createElement('div');actions.className='split-actions';const cancel=document.createElement('button'),apply=document.createElement('button');cancel.textContent='取消';apply.textContent='应用';apply.dataset.action='apply';actions.append(cancel,apply);dialog.append(actions);
    const mixedTargets=document.createElement('div');mixedTargets.className='split-targets';mixedTargets.dataset.field='mixedTargets';const mixedField=field('逐项目标',mixedTargets);
    const assignments=[];
    let lastGroup;
    const refresh=()=>{
      const bound=mode.value==='bound',mixed=destination.value==='mixed';
      groupField.hidden=noteCount===1||mixed;
      if(bound&&noteCount>1)group.value='individual';
      group.disabled=bound&&noteCount>1;
      if(lastGroup!==group.value){newCount.value=String(group.value==='individual'?noteCount:sourceCount);lastGroup=group.value;}
      allocationField.hidden=bound||noteCount===1||(!mixed&&group.value==='together');
      newCountField.hidden=destination.value!=='new'||noteCount===sourceCount;
      targetField.hidden=destination.value!=='existing';mixedField.hidden=!mixed;fitField.hidden=!bound;leadField.hidden=!bound;reverseField.hidden=!bound;reverseHold.disabled=!chosen.notes.some(e=>chart.judgeLineList[e.lineIndex].notes[e.index].type===2);
      const multiple=group.value==='individual'&&noteCount>1;let kept=false;for(const input of targets.querySelectorAll('input')){if(!multiple&&input.checked){if(kept)input.checked=false;kept=true;}input.type=multiple?'checkbox':'radio';}
      if(mixed&&!assignments.length){
        const positions=new Map(chosen.notes.map((entry,i)=>[entry,i]));
        for(const entry of orderEntries(chart,chosen.notes)){
          const line=chart.judgeLineList[entry.lineIndex], note=line.notes[entry.index];
          const row=document.createElement('label'),text=document.createElement('span');
          text.textContent=`线号 ${entry.lineIndex} · 音符 ${entry.index+1} · ${note.startTime.join('/')}`;
          const target=select([['new','单独新建一条线'],['shared','共用本来源的一组新线'],...chart.judgeLineList.map((l,i)=>[String(i),`已有 ${i} · ${l.Name||'未命名判定线'}`])]);
          const shared=document.createElement('input');shared.type='number';shared.min='1';shared.max=String(noteCount);shared.step='1';shared.value='1';shared.title='新线组号（相同来源、相同组号共用）';shared.setAttribute('aria-label',shared.title);shared.style.maxWidth='5em';shared.hidden=true;
          target.onchange=()=>{shared.hidden=target.value!=='shared';};
          row.append(text,target,shared);mixedTargets.append(row);assignments[positions.get(entry)]={entry,target,shared};
        }
      }
      for(const {target,shared} of assignments){target.options[1].disabled=false;shared.hidden=target.value!=='shared';}
      hint.textContent=bound?'同源普通音符可错峰复用，Hold 独占；已有线须为无后代的默认空线。复用会限制提前可见时长。':mixed?'按判定时间列出音符；相同来源的音符填相同新线组号即可共用，已有线也可重复选。':destination.value==='new'?'每个来源至少一条新线，并保留对应父线。分组决定默认条数，可修改总数。':'保留已有线的原有运动与速度。智能复用检查入窗、双押和已有音符，线数不足时不应用。';
    };
    mode.onchange=group.onchange=destination.onchange=refresh;refresh();cancel.onclick=()=>dialog.close();
    apply.onclick=()=>{error.textContent='';try{
      if(editor.session.chart!==chart)throw Error('谱面或选区已发生修改，请关闭窗口后重新选择音符。');
       const mixed=destination.value==='mixed', normal=mode.value==='normal', sharedGroups=new Map();
       const selectedTargets=mixed?assignments.map(({entry,target,shared})=>{
         if(target.value==='new')return null;
         if(target.value!=='shared')return Number(target.value);
         const id=shared.valueAsNumber;
         if(!Number.isInteger(id)||id<1||id>noteCount)throw Error(`新线组号必须为 1 至 ${noteCount}`);
         const key=`${entry.lineIndex}:${id}`;
         if(!sharedGroups.has(key))sharedGroups.set(key,`new:${sharedGroups.size}`);
         return sharedGroups.get(key);
       }):[...targets.querySelectorAll('input:checked')].map(o=>Number(o.value));
      const result=splitNotes(chart,chosen.notes,{mode:mode.value,group:mixed||noteCount===1?'individual':group.value,destination:destination.value,targets:selectedTargets,allocation:normal?allocation.value:'smart',newLineCount:destination.value==='new'?newCount.valueAsNumber:undefined,leadBeats:Number(lead.value),speedFit:mode.value==='bound'&&speedFit.checked,fitPrecision:Number(api.settings.get('fit-precision')??.01),fitDensity:Number(api.settings.get('fit-density')??256),fitSubdivisions:Number(api.settings.get('fit-subdivisions')??2),reverseHold:mode.value==='bound'&&!reverseHold.disabled&&reverseHold.checked,durationSeconds:Number(editor.audio?.duration)});
      commitSplit(editor.session,result.chart);
      editor.invalidate();dialog.close();api.notify(`已拆出 ${chosen.notes.length} 个音符，新建 ${result.created.length} 条线`);
    }catch(e){error.textContent=e.message||String(e);}};
    dialog.addEventListener('close',()=>{dialog?.remove();dialog=null;},{once:true});api.mount(dialog,document.body);dialog.showModal();
  };
  button.onclick=open;
  api.commands.register({id:'open-split',title:'一键拆线：打开拆线窗口',setting:'open-key',run:()=>{if(editor.home||!editor.hasDocument||document.querySelector('dialog[open]'))return;if(editor.session.focus!=='notes')return;snapshot=capture();if(!snapshot.notes.length){api.notify('请先选择音符','warning');return;}open();}});
  return()=>{window.removeEventListener('contextmenu',onContext,true);button.remove();dialog?.remove();style.remove();};
}
