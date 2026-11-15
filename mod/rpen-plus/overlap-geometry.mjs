export function fanLayout(items,{nearX=18,nearY=9,stepDegrees=18,maxDegrees=72}={}){
 const parents=items.map((_,i)=>i),root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
 const order=items.map((_,i)=>i).sort((a,b)=>items[a].y-items[b].y||a-b);
 for(let a=0;a<order.length;a++)for(let b=a+1;b<order.length&&items[order[b]].y-items[order[a]].y<=nearY;b++){
  const i=order[a],j=order[b];if(items[i].item?.type===2||items[j].item?.type===2||items[i].type===2||items[j].type===2||items[i].panel!==items[j].panel||Math.abs(items[i].x-items[j].x)>nearX)continue;parents[root(j)]=root(i);
 }
 const groups=new Map();for(let i=0;i<items.length;i++){const k=root(i);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(i);}
 const result=items.map(item=>({...item,angle:0,offsetX:0,offsetY:0}));
 for(const group of groups.values()){group.sort((a,b)=>(items[a].lineIndex??0)-(items[b].lineIndex??0)||(items[a].index??a)-(items[b].index??b));const step=Math.min(Math.max(0,stepDegrees),Math.max(0,maxDegrees)/Math.max(1,group.length-1));for(let rank=1;rank<group.length;rank++)result[group[rank]].angle=step*rank*Math.PI/180;}
 return result;
}
export function fanHit(item,point){const dx=point.x-item.x-item.offsetX,dy=point.y-item.y-item.offsetY,c=Math.cos(item.angle),s=Math.sin(item.angle);const x=dx*c+dy*s,y=-dx*s+dy*c;return Math.abs(x)<=item.width/2&&Math.abs(y)<=item.height/2;}
