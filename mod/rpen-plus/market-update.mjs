import{readZip}from'@rpen/platform/archive.mjs';
import{parseModPackage,MOD_LIMITS}from'@rpen/core/mod-package.mjs';
import{storeMod}from'@rpen/platform/mods.mjs';
const BASE='https://cn.skam.cc/przone/mods/';
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async b=>hex(await crypto.subtle.digest('SHA-256',b));
export async function marketContentHash(files){const enc=new TextEncoder(),sorted=[...files].sort(([a],[b])=>{const x=enc.encode(a),y=enc.encode(b);for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];return x.length-y.length;});const rows=[];for(const[p,b]of sorted)rows.push(p+'\0'+await sha(b)+'\n');return sha(enc.encode(rows.join('')));}
const semver=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;
export function compareMarketVersions(a,b){
 const x=typeof a==='string'&&a.match(semver),y=typeof b==='string'&&b.match(semver);if(!x||!y)throw Error('市场版本号无效');
 for(let i=1;i<=3;i++){const d=BigInt(x[i])-BigInt(y[i]);if(d)return d>0n?1:-1;}
 if(x[4]===y[4])return 0;if(!x[4])return 1;if(!y[4])return -1;
 const p=x[4].split('.'),q=y[4].split('.');for(let i=0;i<Math.max(p.length,q.length);i++){if(p[i]===undefined)return -1;if(q[i]===undefined)return 1;if(p[i]===q[i])continue;const pn=/^\d+$/.test(p[i]),qn=/^\d+$/.test(q[i]);if(pn&&qn)return BigInt(p[i])>BigInt(q[i])?1:-1;if(pn!==qn)return pn?-1:1;return p[i]>q[i]?1:-1;}return 0;
}
export function validateMarketItems(json,installed){
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x),hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(!object(json)||json.ok!==true||!object(json.data)||!Array.isArray(json.data.items)||json.data.items.length>256)throw Error('模组市场返回的数据无效');
 const ids=new Map(installed.map(r=>[r.id,r])),seen=new Set();
 return json.data.items.map(item=>{
  if(!object(item)||typeof item.id!=='string'||!ids.has(item.id)||seen.has(item.id)||typeof item.available!=='boolean'||(item.available&&typeof item.update!=='boolean'))throw Error('模组市场条目无效或重复');seen.add(item.id);
  if(!item.available){if(item.update)throw Error('模组市场更新状态无效');return {id:item.id,available:false,update:false};}
  const comparison=compareMarketVersions(item.version,ids.get(item.id).version);
  if(!hash(item.sha256)||!hash(item.content_hash)||typeof item.download!=='string'||item.download.length>4096)throw Error('模组市场下载信息无效');
  const url=new URL(item.download,BASE);if(url.origin!==new URL(BASE).origin||url.username||url.password||url.hash||url.pathname!=='/przone/mods/api.php'||url.searchParams.get('action')!=='download')throw Error('市场下载地址无效');
  return {id:item.id,available:true,update:item.update&&comparison>0,version:item.version,sha256:item.sha256,content_hash:item.content_hash,download:url.href};
 });
}
export async function marketRequest(url,options,controller,limit,timeout=20000){
 const signal=controller.signal;let timer,reader,abort;
 const cancelled=new Promise((_,reject)=>{abort=()=>reject(new DOMException('请求已取消','AbortError'));if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});});
 const work=(async()=>{const response=await fetch(url,{...options,signal,credentials:'omit',redirect:'error'});if(!response.ok)throw Error('模组市场请求失败（HTTP）：'+response.status);
  if(Number(response.headers.get('content-length'))>limit)throw Error('市场响应体积超出上限');
  if(!response.body?.getReader)throw Error('市场响应缺少可读取的数据流');reader=response.body.getReader();const chunks=[];let bytes=0;
  for(;;){const part=await reader.read();if(signal.aborted)throw new DOMException('请求已取消','AbortError');if(part.done)break;bytes+=part.value.byteLength;if(bytes>limit)throw Error('市场响应体积超出上限');chunks.push(part.value);}
  const buffer=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){buffer.set(chunk,offset);offset+=chunk.length;}return buffer;
 })();
 const abortOnTimeout=()=>controller.abort();timer=setTimeout(abortOnTimeout,timeout);
 try{return await Promise.race([work,cancelled]);}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);if(reader)void reader.cancel().catch(()=>{});}
}
const copyFiles=files=>new Map([...files].map(([path,bytes])=>[path,new Uint8Array(bytes).slice()]));
const sameFiles=(files,snapshot)=>files.size===snapshot.size&&[...snapshot].every(([path,bytes])=>{const current=files.get(path);return current?.byteLength===bytes.byteLength&&bytes.every((value,i)=>current[i]===value);});
export function installMarketUpdates(api){
 const m=globalThis.rpenMods.manager,results=new Map(),root=document.createElement('div');root.className='rpp-market-updates';root.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap';let disposed=false,busy=false,controller=null,ownedWarning=null,committing=false;
 const status=document.createElement('span');status.setAttribute('role','status');status.style.cssText='font-size:12px;flex:1 1 250px';
 const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;root.append(b);return b;};
 const fresh=entry=>entry&&m.records.get(entry.id)===entry.record&&!entry.record.builtin&&entry.record.manifest.id===entry.id&&entry.record.manifest.version===entry.localVersion&&sameFiles(entry.record.files,entry.files);
 const get=id=>{const entry=results.get(id);if(entry&&!fresh(entry)){results.delete(id);return null;}return entry;};
 const checked=()=>{const entry=get(m.selected);install.disabled=busy||m.busy||!entry?.item.update;current.disabled=all.disabled=busy||m.busy;};
 const describe=item=>!item?'尚未检查':!item.available?'市场未收录或暂无公开版本':item.update?`可更新至 ${item.version}`:`市场公开版本为 ${item.version}，无需更新`;
 const assertFresh=async entry=>{if(disposed||!fresh(entry)||await marketContentHash(entry.record.files)!==entry.localHash||disposed||!fresh(entry))throw Error('本地模组文件已变更或操作已取消，请重新检查更新');};
 async function check(ids){
  if(busy||m.busy||disposed)return;const records=[...new Set(ids)].map(id=>m.records.get(id)).filter(r=>r&&!r.builtin&&!r.deferred);if(!records.length){status.textContent='没有可检查更新的外部模组（内置模组随编辑器更新）';return;}
  busy=true;controller=new AbortController();checked();try{
   status.textContent='正在查询模组市场公开版本…';let found=0,updates=0;
   for(let i=0;i<records.length;i+=256){
    const entries=[];for(const record of records.slice(i,i+256)){const files=copyFiles(record.files),entry={id:record.manifest.id,record,localVersion:record.manifest.version,files,localHash:await marketContentHash(files)};compareMarketVersions(entry.localVersion,entry.localVersion);entries.push(entry);results.delete(entry.id);}
    if(disposed)return;const installed=entries.map(e=>({id:e.id,version:e.localVersion,content_hash:e.localHash}));
    const bytes=await marketRequest(BASE+'api.php?action=check-updates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({installed})},controller,2*1024*1024);
    const items=validateMarketItems(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),installed);
    if(disposed)return;for(const item of items){const entry=entries.find(e=>e.id===item.id);if(!fresh(entry))continue;results.set(item.id,{...entry,item});if(item.available)found++;if(item.update)updates++;}
   }
   if(!disposed)status.textContent=records.length===1?describe(get(records[0].manifest.id)?.item):`已检查 ${records.length} 个外部模组：市场收录 ${found} 个，可更新 ${updates} 个。选择模组可查看详情。`;
  }catch(e){if(!disposed)status.textContent=e.name==='AbortError'?'检查超时或已取消':e.message;}finally{busy=false;if(!disposed)checked();}
 }
 const current=button('检查当前更新',()=>check([m.selected])),all=button('检查全部更新',()=>check([...m.records.keys()]));
 async function installRecord(entry,next){
  if(m.busy||m.warning?.open||m.warningResolve)throw Error('请先完成当前模组操作');m.busy=true;
  const restores=[],offIds=new Set();let stopped=false,nativeDisable;
  const guard=(key,wrap)=>{const descriptor=Object.getOwnPropertyDescriptor(m,key),original=m[key];if(typeof original!=='function')return original;const guarded=wrap(original);Object.defineProperty(m,key,{configurable:true,writable:true,value:guarded});restores.push(()=>{if(Object.getOwnPropertyDescriptor(m,key)?.value!==guarded)return;if(descriptor)Object.defineProperty(m,key,descriptor);else delete m[key];});return original;};
  const markOff=id=>{if(offIds.has(id))return;offIds.add(id);for(const [other,record]of m.records)if(record.manifest.dependencies?.includes(id))markOff(other);};
  const ownDisable=(...args)=>nativeDisable.apply(ownReceiver,args);
  const ownReceiver=new Proxy(m,{get(target,key,receiver){return key==='disable'?ownDisable:Reflect.get(target,key,receiver);}});
  try{
   guard('remove',()=>async()=>{throw Error('正在安装市场更新，请完成后再移除模组');});
   guard('disableAll',original=>function(...args){stopped=true;return original.apply(this,args);});
   nativeDisable=guard('disable',original=>function(id,...args){markOff(id);return original.call(this,id,...args);});
   await assertFresh(entry);
   const review=m.review(next);ownedWarning=m.warningResolve;
   let accepted;try{accepted=await review;}finally{ownedWarning=null;}
   if(!accepted||disposed)return false;await assertFresh(entry);
   if(!confirm('将覆盖已安装的同 ID 模组，新版本默认关闭。是否继续？'))return false;
   await assertFresh(entry);
   const oldOptions=structuredClone(m.options),oldDesired=new Set(m.desired),oldLoaded=[...m.runtime.loaded.keys()],oldErrors=new Map(m.errors);
   let desiredBaseline=null;const removedDesired=new Set();
   const restoreDesired=()=>{if(desiredBaseline)for(const id of desiredBaseline)if(!m.desired.has(id))removedDesired.add(id);const desired=new Set(stopped?[]:[...oldDesired,...m.desired].filter(id=>!offIds.has(id)&&!removedDesired.has(id)));desiredBaseline=new Set(desired);return desired;};
   committing=true;let storeAttempted=false;
   try{await ownDisable(entry.id);desiredBaseline=new Set(m.desired);if(!fresh(entry)||await marketContentHash(entry.record.files)!==entry.localHash||!fresh(entry))throw Error('本地模组文件已变更，请重新检查更新');storeAttempted=true;await storeMod(next);if(!fresh(entry))throw Error('本地模组已被其他操作替换，请重新检查更新');m.records.set(entry.id,next);m.desired.delete(entry.id);m.persist();}
   catch(error){
    const failures=[];
    if(m.records.get(entry.id)===entry.record||m.records.get(entry.id)===next){
     m.records.set(entry.id,entry.record);if(oldErrors.has(entry.id))m.errors.set(entry.id,oldErrors.get(entry.id));else m.errors.delete(entry.id);
     if(storeAttempted)try{await storeMod(entry.record);}catch(e){failures.push(e.message);}
     m.desired=restoreDesired();
     for(const id of oldLoaded){
      if(stopped)break;if(offIds.has(id)||removedDesired.has(id)||m.runtime.loaded.has(id))continue;
      try{await m.enable(id,false);}catch(e){failures.push(e.message);}
      if(stopped){try{await m.disableAll();}catch(e){failures.push(e.message);}break;}
      for(const offId of offIds)if(m.runtime.loaded.has(offId))try{await ownDisable(offId);}catch(e){failures.push(e.message);}
     }
     m.desired=restoreDesired();for(const id of removedDesired)if(m.runtime.loaded.has(id))try{await ownDisable(id);}catch(e){failures.push(e.message);}try{m.persist();}catch(e){failures.push(e.message);}
    }else failures.push('本地模组已被其他操作替换，未覆盖');
    if(failures.length)throw Error(error.message+'；恢复失败：'+failures.join('；'));throw error;
   }finally{committing=false;}
   m.selected=entry.id;m.message.textContent='更新已安装，新版本默认关闭';m.renderList();return true;
  }finally{for(const restore of restores.reverse())restore();m.busy=false;if(!disposed)m.renderList();}
 }
 const install=button('更新当前模组',async()=>{
  const entry=get(m.selected);if(busy||m.busy||disposed||!entry?.item.update)return;busy=true;controller=new AbortController();checked();
  try{
   await assertFresh(entry);status.textContent='正在下载并校验更新包…';const item=entry.item;
   const buffer=await marketRequest(item.download,{},controller,129*1024*1024,60000);if(await sha(buffer)!==item.sha256)throw Error('更新包 SHA-256 校验不匹配，未安装');
   const files=await readZip(buffer.buffer,{maxFiles:MOD_LIMITS.files,maxBytes:MOD_LIMITS.bytes,maxFileBytes:MOD_LIMITS.fileBytes}),next=parseModPackage(files);
   if(next.manifest.id!==entry.id||next.manifest.version!==item.version||compareMarketVersions(next.manifest.version,entry.localVersion)<=0)throw Error('更新包 ID 或版本不匹配，未安装');
   if(await marketContentHash(files)!==item.content_hash)throw Error('更新包内容哈希校验不匹配，未安装');
   await assertFresh(entry);status.textContent='校验通过，请在弹窗中确认安装（新版本导入后默认关闭）';
   if(await installRecord(entry,next)){results.delete(entry.id);if(!disposed)status.textContent=m.message.textContent;}
  }catch(e){if(!disposed)status.textContent=e.name==='AbortError'?'下载超时或已取消':e.message;}finally{busy=false;if(!disposed)checked();}
 });
 root.append(status);const hint=document.createElement('small');hint.textContent='点击检查时向 cn.skam.cc 查询模组 ID、版本与内容哈希；内置模组随编辑器更新。';hint.style.cssText='flex-basis:100%;opacity:.7';root.append(hint);m.dialog.querySelector('.mod-manager-body').before(root);
 const off=api.patch(m,'renderDetails',original=>function(...args){const out=original.apply(this,args);const entry=get(this.selected);if(!busy)status.textContent=this.records.get(this.selected)?.builtin?'内置模组随编辑器更新':describe(entry?.item);checked();return out;});checked();
 return()=>{disposed=true;if(!committing)controller?.abort();if(ownedWarning&&m.warningResolve===ownedWarning)m.finishWarning(false);off();root.remove();results.clear();};
}
