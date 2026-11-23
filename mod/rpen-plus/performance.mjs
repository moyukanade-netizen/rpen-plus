import{AssetLibraryPanel}from'@rpen/ui/asset-library.mjs';
import{assetPath,assetBytes,resourceReferences}from'@rpen/platform/files.mjs';
import{LinePanel}from'@rpen/ui/line-panel.mjs';
import{resourceSignature,sameResources}from'./resource-signature.mjs';
import{buildBindingIndex}from'./asset-index.mjs';
import{installLargeImageThumbnails}from'./large-image-thumbnails.mjs';
export function installPerformance(api){
 const active=new WeakMap();
 const lookup=api.patch(AssetLibraryPanel.prototype,'boundLines',original=>function(name){const index=active.get(this);return index?(index.get(name)??[]).slice():original.call(this,name);});
 const render=api.patch(AssetLibraryPanel.prototype,'render',original=>function(...args){const context=this.getContext();if(!context)return original.apply(this,args);const previous=active.get(this),index=buildBindingIndex(context.chart?.judgeLineList??[],texture=>assetPath(context.assets,texture,context.chartName));active.set(this,index);try{return original.apply(this,args);}finally{if(previous)active.set(this,previous);else active.delete(this);}});
 const guards=[];
 for(const method of ['applyLine','setTexture'])guards.push(api.patch(LinePanel.prototype,method,original=>function(...args){
  const snapshot=()=>{const chart=this.getSession().chart,assets=this.getAssets(),name=this.getChartName();return resourceSignature(chart,assets,name,resourceReferences(chart,assets,name).background,assetBytes);};
  const before=snapshot(),afterTexture=this.afterTexture;
  this.afterTexture=(...values)=>{const after=snapshot(),images=api.editor.images;const ready=images?.records instanceof Map&&after.entries.every(entry=>!entry.bytes||(images.records.get(entry.name)?.bytes===entry.bytes&&!images.records.get(entry.name)?.failed&&!images.records.get(entry.name)?.pending));if(ready&&sameResources(before,after)){api.editor.invalidate();return;}return afterTexture.apply(this,values);};
  try{return original.apply(this,args);}finally{this.afterTexture=afterTexture;}
 }));
 const thumbnails=api.patch(LinePanel.prototype,'render',original=>function(...args){const descriptor=Object.getOwnPropertyDescriptor(document,'createElement'),create=document.createElement;document.createElement=function(tag,...rest){const element=create.call(this,tag,...rest);if(String(tag).toLowerCase()==='img'){element.loading='lazy';element.decoding='async';}return element;};try{return original.apply(this,args);}finally{if(descriptor)Object.defineProperty(document,'createElement',descriptor);else delete document.createElement;}});
 const largeThumbnails=installLargeImageThumbnails(api);
  return()=>{largeThumbnails();thumbnails();for(const undo of guards.reverse())undo();render();lookup();};
}
