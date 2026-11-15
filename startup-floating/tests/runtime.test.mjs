import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {EventEmitter}from'node:events';
const source=fs.readFileSync(new URL('../payload/floating.cjs',import.meta.url),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function harness(failure=false){
 const files=new Map(),events=[],child=new EventEmitter();let killed=false;
 child.kill=()=>{killed=true;child.emit('exit',0);};
 const fakeFs={mkdtempSync:()=>'/test/startup',writeFileSync:(p,b)=>{files.set(p,b);events.push(['write',p]);if(p.endsWith('/ready'))files.set('/test/startup/done.expanded','expanded');if(p.endsWith('/fade'))files.set('/test/startup/done','done');},existsSync:p=>files.has(p),unlinkSync:p=>files.delete(p),rmdirSync:()=>events.push(['cleanup'])};
 const require=name=>({'node:fs':fakeFs,'node:os':{tmpdir:()=>'/test'},'node:path':{join:(...p)=>p.join('/')},'node:child_process':{spawn:(exe,args,opts)=>{events.push(['spawn',exe,args,opts]);if(failure)queueMicrotask(()=>child.emit('error',Error('injected helper failure')));return child;}}}[name]);
 const context=vm.createContext({require,Buffer,process:{pid:123},setTimeout,clearTimeout,Date,console:{warn:()=>{}},FLOATING_NATIVE_BASE64:Buffer.from('fixture').toString('base64')});vm.runInContext(source+'\nglobalThis.create=createFloatingStartup;',context);
 const main=new EventEmitter();main.isDestroyed=()=>false;main.webContents={executeJavaScript:s=>{assert(s.includes('__RPEN_FLOATING_READY__')&&s.includes('document.fonts.ready'));return Promise.resolve();}};for(const name of ['maximize','setOpacity','showInactive'])main[name]=(...args)=>events.push([name,...args]);
 return {create:context.create,main,events,files,isKilled:()=>killed};
}
assert(!source.includes('setBounds')&&!source.includes('setShape'),'Electron never animates HWND bounds');
const h=harness(),c=h.create();await c.reveal(h.main);
assert(h.events.some(e=>e[0]==='spawn'&&e[3].stdio==='ignore'));
const ready=h.events.findIndex(e=>e[0]==='write'&&e[1].endsWith('/ready')),show=h.events.findIndex(e=>e[0]==='showInactive'),fade=h.events.findIndex(e=>e[0]==='write'&&e[1].endsWith('/fade'));
assert(ready>=0&&ready<show&&show<fade);assert(h.events.filter(e=>e[0]==='setOpacity').every(e=>e[1]===1),'main is opaque below native splash; desktop cannot bleed through dual alpha');assert(h.isKilled());assert.equal(h.files.size,0);
const f=harness(true),fc=f.create();await sleep(1);await fc.reveal(f.main);assert(f.events.some(e=>e[0]==='showInactive'));assert.equal(f.files.size,0);
console.log('PASS native helper protocol, expanded-before-main ordering, opaque main underlay, fade request, helper failure display fallback and temporary file cleanup; real visual acceptance required separately');
