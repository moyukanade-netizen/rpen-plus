export function boundedGridIndices(count,pixelWidth,minPixels=2){if(!Number.isFinite(count)||count<2||count>Number.MAX_SAFE_INTEGER||!Number.isFinite(pixelWidth)||pixelWidth<=0)throw Error("网格参数超出有效计算范围");const stride=Math.max(1,Math.ceil(count*minPixels/pixelWidth)),indices=[];for(let i=0;i<=count;i+=stride){indices.push(i);if(i+stride===i)throw Error("网格过密，超出当前数值精度范围");}if(indices.at(-1)!==count)indices.push(count);return indices;}
export function visibleGridLanes(count,start,end,pixelsPerUnit,minPixels=2){
 if(!Number.isFinite(count)||count<2||count>Number.MAX_SAFE_INTEGER||![start,end,pixelsPerUnit,minPixels].every(Number.isFinite)||pixelsPerUnit<=0||minPixels<=0||end<start)throw Error("网格参数超出有效计算范围");
 const spacing=1350/(count-1),first=-(Math.floor(count+.01)-1)/2;
 const low=Math.ceil(start/spacing-first),high=Math.floor(end/spacing-first);
 if(!Number.isSafeInteger(low)||!Number.isSafeInteger(high))throw Error("可视网格数量超出计算上限");
 const stride=Math.max(1,Math.ceil(minPixels/(spacing*pixelsPerUnit)));
 const lanes=[];let i=Math.ceil(low/stride)*stride;
 for(;i<=high;i+=stride){lanes.push((i+first)*spacing);if(lanes.length>100000)throw Error("可视网格密度超出画面绘制上限");if(i+stride===i)throw Error("网格过密，超出当前数值精度范围");}
 for(const x of[-675,0,675])if(x>=start&&x<=end&&!lanes.some(v=>Math.abs(v-x)<1e-9))lanes.push(x);
 return{lanes:lanes.sort((a,b)=>a-b),spacing,stride};
}
