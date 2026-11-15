export const MAX_WAV_BYTES = 128 * 1024 * 1024;
export const AUDIO_CHUNK_FRAMES = 131072;
const number = (value, label) => {
  if (typeof value === 'string' && !value.trim()) throw Error(`${label}不能为空`);
  const result = Number(value);
  if (!Number.isFinite(result)) throw Error(`${label}必须是有限数字`);
  return result;
};
export function planAudioBeats({ sampleRate, length, numberOfChannels, headBeats=0, tailBeats=0, mode='adjust', startBeat=0, endBeat='', bpm, maxBytes = MAX_WAV_BYTES }) {
  sampleRate = number(sampleRate, '采样率'); length = number(length, '帧数'); numberOfChannels = number(numberOfChannels, '声道数');
  bpm = number(bpm, '参考 BPM'); headBeats = number(headBeats, '开头拍数'); tailBeats = number(tailBeats, '结尾拍数');
  if (!Number.isInteger(sampleRate) || sampleRate <= 0 || !Number.isSafeInteger(length) || length <= 0 || !Number.isInteger(numberOfChannels) || numberOfChannels < 1 || numberOfChannels > 32 || bpm <= 0) throw Error('音频参数或 BPM 无效');
  const frames = beats => Math.sign(beats) * Math.round(Math.abs(beats) * 60 / bpm * sampleRate);
  if(!['adjust','range'].includes(mode))throw Error('音频处理模式无效');
  let headFrames=frames(headBeats),tailFrames=frames(tailBeats);
  if(mode==='range'){const start=number(startBeat,'保留起点拍'),end=endBeat===''||endBeat===undefined?null:number(endBeat,'保留终点拍');if(start<0||end!==null&&(end<0||end<=start))throw Error('保留终点必须大于起点，拍点不能为负数');const a=frames(start),b=end===null?length:frames(end);if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b>length||a>=b)throw Error('保留范围必须位于原音频内且至少有1帧');headFrames=-a;tailFrames=b-length;}
  const outputFrames = length + headFrames + tailFrames;
  if (![headFrames, tailFrames, outputFrames].every(Number.isSafeInteger) || outputFrames <= 0) throw Error('处理后的音频长度必须大于 0');
  const cropHead = Math.max(0, -headFrames), cropTail = Math.max(0, -tailFrames);
  if (cropHead + cropTail >= length) throw Error('裁切范围不能移除全部原音乐');
  const bytes = 44 + outputFrames * numberOfChannels * 2;
  if (!Number.isSafeInteger(bytes) || bytes > Math.min(MAX_WAV_BYTES, maxBytes) || bytes > 0xffffffff) throw Error('生成 WAV 超过内存上限（128 MiB）');
  return { sampleRate, length, numberOfChannels, bpm, headBeats, tailBeats, headFrames, tailFrames, outputFrames, bytes, sourceStart: cropHead, sourceEnd: length - cropTail, outputStart: Math.max(0, headFrames), duration: outputFrames / sampleRate };
}
export async function encodeAudioBeats({ channelData, ...options }, { signal, check = () => {}, yieldTask = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
  if (!Array.isArray(channelData) || !channelData.length || channelData.some(channel => !(channel instanceof Float32Array) || channel.length !== channelData[0].length)) throw Error('声道数据无效');
  const plan = planAudioBeats({ ...options, length: channelData[0].length, numberOfChannels: channelData.length });
  const verify = () => { if (signal?.aborted) { const error = Error('音频操作已取消'); error.name = 'AbortError'; throw error; } check(); };
  verify();
  const bytes = new Uint8Array(plan.bytes), view = new DataView(bytes.buffer);
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, plan.numberOfChannels, true); view.setUint32(24, plan.sampleRate, true); view.setUint32(28, plan.sampleRate * plan.numberOfChannels * 2, true); view.setUint16(32, plan.numberOfChannels * 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, bytes.length - 44, true);
  for (let block = 0; block < plan.outputFrames; block += AUDIO_CHUNK_FRAMES) {
    verify();
    const end = Math.min(plan.outputFrames, block + AUDIO_CHUNK_FRAMES);
    for (let frame = block; frame < end; frame++) {
      const source = frame - plan.headFrames;
      if (source < plan.sourceStart || source >= plan.sourceEnd) continue;
      for (let channel = 0; channel < plan.numberOfChannels; channel++) {
        const value = Math.max(-1, Math.min(1, channelData[channel][source] || 0));
        view.setInt16(44 + (frame * plan.numberOfChannels + channel) * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
      }
    }
    await yieldTask();
  }
  verify();
  return { bytes, plan };
}
