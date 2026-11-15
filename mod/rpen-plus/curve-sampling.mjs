export function sampleCurvePositions(notes,{start,end,startX,endX,density=1,left=0,right=1,value,time}){
 if(![start,end,startX,endX,density,left,right].every(Number.isFinite)||end<start||density<=0||left<0||right>1||left>=right)throw Error('自定义曲线参数或截取范围无效');
 const ya=value(left),yb=value(right);if(!Number.isFinite(ya)||!Number.isFinite(yb)||Math.abs(yb-ya)<1e-10)throw Error("截取区间起点与终点不能相同，请调整截取范围");
 return notes.map((note,i)=>{const t=end===start?(i+1)/(density+1):(time(note)-start)/(end-start),amount=(value(left+(right-left)*t)-ya)/(yb-ya),positionX=startX+(endX-startX)*amount;if(!Number.isFinite(positionX))throw Error("曲线采样结果超出有效坐标范围，请检查参数");return{...note,positionX};});
}
