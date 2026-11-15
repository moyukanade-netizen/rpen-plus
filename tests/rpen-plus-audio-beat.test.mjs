import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { encodeAudioBeats, planAudioBeats, MAX_WAV_BYTES, AUDIO_CHUNK_FRAMES } from '../mod/rpen-plus/audio-beat-core.mjs';

const samples = bytes => { const view = new DataView(bytes.buffer); return Array.from({length:(bytes.length-44)/2},(_,i)=>view.getInt16(44+i*2,true)); };
const options = { sampleRate:4, bpm:60, headBeats:0, tailBeats:0 };
const fast = { yieldTask:async()=>{} };
test('absolute original beat range uses both original coordinates and exact sample frames',async()=>{const data=Float32Array.from({length:16},(_,i)=>i/16);const{plan,bytes}=await encodeAudioBeats({...options,channelData:[data],mode:'range',startBeat:1,endBeat:3},fast);assert.equal(plan.sourceStart,4);assert.equal(plan.sourceEnd,12);assert.equal(plan.outputFrames,8);assert.deepEqual(samples(bytes),Array.from(data.slice(4,12),v=>Math.round(v*32767)));});
test('range fractional beats, empty endpoint and invalid boundaries',()=>{const o={...options,length:16,numberOfChannels:1,mode:'range'};assert.equal(planAudioBeats({...o,startBeat:.375,endBeat:''}).sourceStart,2);assert.equal(planAudioBeats({...o,startBeat:1,endBeat:''}).sourceEnd,16);for(const pair of[[-1,2],[2,1],[2,2],[0,5],[4,''],['',2],[0,'no']])assert.throws(()=>planAudioBeats({...o,startBeat:pair[0],endBeat:pair[1]}));});
test('PCM16 WAV retains rate, channel order, clipping and little endian header', async()=>{
  const {bytes,plan} = await encodeAudioBeats({...options,channelData:[new Float32Array([-1,-.5,0,1]),new Float32Array([1,.5,2,-2])]},fast);
  const v = new DataView(bytes.buffer);
  assert.equal(new TextDecoder().decode(bytes.slice(0,4)),'RIFF');
  assert.equal(new TextDecoder().decode(bytes.slice(8,16)),'WAVEfmt ');
  assert.equal(new TextDecoder().decode(bytes.slice(36,40)),'data');
  assert.equal(v.getUint32(4,true),bytes.length-8); assert.equal(v.getUint16(20,true),1); assert.equal(v.getUint16(22,true),2); assert.equal(v.getUint32(24,true),4); assert.equal(v.getUint32(28,true),16); assert.equal(v.getUint16(32,true),4); assert.equal(v.getUint16(34,true),16); assert.equal(v.getUint32(40,true),16);
  assert.deepEqual(samples(bytes),[-32768,32767,-16384,16384,0,32767,32767,-32768]); assert.equal(plan.duration,1);
});
test('head and tail padding creates exact silence on all channels', async()=>{
  const channelData=[new Float32Array([.25,.5]),new Float32Array([-.25,-.5])];
  const {bytes,plan}=await encodeAudioBeats({...options,channelData,headBeats:.5,tailBeats:.25},fast);
  assert.equal(plan.outputFrames,5); assert.deepEqual(samples(bytes),[0,0,0,0,8192,-8192,16384,-16384,0,0]);
  assert.deepEqual([...channelData[0]],[.25,.5]);
});
test('negative head/tail removes only requested source frames', async()=>{
  const {bytes,plan}=await encodeAudioBeats({...options,channelData:[new Float32Array([.1,.2,.3,.4,.5,.6])],headBeats:-.25,tailBeats:-.5},fast);
  assert.equal(plan.outputFrames,3); assert.deepEqual(samples(bytes),[6553,9830,13107]);
});
test('mixed padding and cropping keeps correct source window', async()=>{
  const channelData=[new Float32Array([.25,.5,.75,1])];
  assert.deepEqual(samples((await encodeAudioBeats({...options,channelData,headBeats:.5,tailBeats:-.25},fast)).bytes),[0,0,8192,16384,24575]);
  assert.deepEqual(samples((await encodeAudioBeats({...options,channelData,headBeats:-.25,tailBeats:.5},fast)).bytes),[16384,24575,32767,0,0]);
});
test('signed fractional beat changes round symmetrically to nearest frame',()=>{
  const base={...options,length:20,numberOfChannels:1};
  assert.equal(planAudioBeats({...base,headBeats:.125}).headFrames,1);
  assert.equal(planAudioBeats({...base,headBeats:-.125}).headFrames,-1);
  assert.equal(planAudioBeats({...base,length:48000,sampleRate:48000,bpm:196,headBeats:1,tailBeats:-.5}).outputFrames,48000+14694-7347);
});
test('reject blanks, NaN, nonpositive BPM, empty output and unreasonable memory before allocation',async()=>{
  const base={...options,length:4,numberOfChannels:1};
  for (const change of [{headBeats:''},{tailBeats:' '},{bpm:''},{bpm:0},{bpm:-1},{headBeats:NaN},{tailBeats:Infinity},{headBeats:-1},{headBeats:-2,tailBeats:3},{headBeats:1e100},{headBeats:MAX_WAV_BYTES}]) assert.throws(()=>planAudioBeats({...base,...change}));
  assert.throws(()=>planAudioBeats({...base,maxBytes:48}));
  await assert.rejects(encodeAudioBeats({...options,channelData:[new Float32Array(4),new Float32Array(3)]}),/声道/);
});
test('yields every chunk and cancels during processing before returning any output',async()=>{
  const controller=new AbortController(); let yields=0,checks=0;
  await assert.rejects(encodeAudioBeats({...options,channelData:[new Float32Array(AUDIO_CHUNK_FRAMES*3)]},{signal:controller.signal,check:()=>checks++,yieldTask:async()=>{yields++;controller.abort();}}),{name:'AbortError'});
  assert.equal(yields,1); assert.equal(checks,2);
});
test('source identity guard runs after final yield to cancel session changes before commit',async()=>{
  let changed=false;
  await assert.rejects(encodeAudioBeats({...options,channelData:[new Float32Array(4)]},{check:()=>{if(changed)throw Error('session changed');},yieldTask:async()=>{changed=true;}}),/session changed/);
});
test('large silent padding still yields without allocating intermediate float audio',async()=>{
  let yields=0;
  const {plan,bytes}=await encodeAudioBeats({...options,headBeats:AUDIO_CHUNK_FRAMES/4,channelData:[new Float32Array([1])]},{yieldTask:async()=>{yields++;}});
  assert.equal(yields,2); assert.equal(bytes.length,44+plan.outputFrames*2); assert.equal(samples(bytes).at(-1),32767);
});
test('tool uses official song write API and isolates audio from chart mutation',async()=>{
  const code=await readFile(new URL('../mod/rpen-plus/audio-beat-tool.mjs',import.meta.url),'utf8');
  assert.match(code,/data-panel="chart"\] \.action-grid/);assert.doesNotMatch(code,/\.inspector-tabs/); assert.match(code,/e\.agent\.writeAsset/); assert.match(code,/writer\(\)\(outputName, result\.bytes, 'song'\)/); assert.match(code,/writer\(\)\(baseline\.name, baseline\.bytes, 'song'\)/);
  assert.match(code,/globalThis\.confirm/); assert.match(code,/e\.chart !== chart/); assert.match(code,/e\.audio\.buffer !== source/); assert.match(code,/songName\(\) !== name/);
  assert.doesNotMatch(code,/\.commit\(|\.save\(|new AudioContext|fetch\(|ffmpeg|\.offset\s*=/);
});
