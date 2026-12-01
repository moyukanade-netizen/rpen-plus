import { EventTrack } from '@rpen/core/events.mjs';
import { LineRuntime } from '@rpen/core/scene.mjs';
import { upperBound } from '@rpen/core/beat.mjs';

const nativeValue = EventTrack.prototype.value;
const nativeSample = EventTrack.prototype.sample;
const nativeState = LineRuntime.prototype.state;
const nativeValueOfLine = LineRuntime.prototype.value;

// Keep native cursor semantics, including the last event for tied start times,
// and delegate nontrivial ease domains, trajectories, text and custom curves.
function sample(track, seconds) {
  if (!track.events.length) return track.fallback;
  const events=track.events, i=track.cursor, current=events[i], next=events[i+1];
  if (!Number.isFinite(seconds) || !current || seconds < current.start && i !== 0 || next && seconds >= next.start) {
    track.cursor=Math.max(0,upperBound(events,seconds,entry=>entry.start)-1);
  }
  const entry=events[track.cursor], e=entry.event, start=e.start, end=e.end;
  if (!e.customEasing && !e.trajectory) {
    if (typeof start==='number' && start===end) return start;
    if (!e.bezier && (e.easingType===1 || e.easingType===undefined) && (e.easingLeft??0)===0 && (e.easingRight??1)===1) {
      const t=entry.end<=entry.start?1:Math.max(0,Math.min(1,(seconds-entry.start)/(entry.end-entry.start)));
      if (typeof start==='number' && typeof end==='number') return start+(end-start)*t;
      if (Array.isArray(start)&&Array.isArray(end)&&start.length===3&&end.length===3) {
        if(start[0]===end[0]&&start[1]===end[1]&&start[2]===end[2])return start;
        return [start[0]+(end[0]-start[0])*t,start[1]+(end[1]-start[1])*t,start[2]+(end[2]-start[2])*t];
      }
    }
  }
  return nativeSample.call(track,entry,seconds);
}
const value = (track, seconds) => track.value===nativeValue && track.sample===nativeSample ? sample(track,seconds) : track.value(seconds);
function sum(tracks,seconds) {
  let n=0;
  for(let i=0;i<tracks.length;i++) n+=Number(value(tracks[i],seconds));
  return n;
}

export function sampleStoryboardLine(runtime, seconds) {
  if(!Number.isFinite(seconds) || runtime.state!==nativeState || runtime.value!==nativeValueOfLine)return runtime.state(seconds);
  const tracks=runtime.tracks, ext=runtime.extended;
  return {x:sum(tracks.moveXEvents,seconds),y:sum(tracks.moveYEvents,seconds),
    rotation:sum(tracks.rotateEvents,seconds),alpha:sum(tracks.alphaEvents,seconds),
    scaleX:value(ext.scaleXEvents,seconds),scaleY:value(ext.scaleYEvents,seconds),color:value(ext.colorEvents,seconds),
    text:value(ext.textEvents,seconds),incline:value(ext.inclineEvents,seconds),floor:runtime.floor(seconds)};
}
