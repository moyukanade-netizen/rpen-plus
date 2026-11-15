export function rotateScreenPoint(point,origin,angle){const x=point.x-origin.x,y=point.y-origin.y,c=Math.cos(angle),s=Math.sin(angle);return{x:origin.x+x*c-y*s,y:origin.y+x*s+y*c};}
export function angularDelta(from,to){return Math.atan2(Math.sin(to-from),Math.cos(to-from));}
// Bounds in the unrotated drawing space. No larger backing texture is needed.
export function inverseRotatedBounds(width,height,origin,angle){
  if(!angle)return{left:0,top:0,width,height};
  const points=[{x:0,y:0},{x:width,y:0},{x:width,y:height},{x:0,y:height}].map(point=>rotateScreenPoint(point,origin,-angle));
  const left=Math.min(...points.map(p=>p.x)),top=Math.min(...points.map(p=>p.y));
  return{left,top,width:Math.max(...points.map(p=>p.x))-left,height:Math.max(...points.map(p=>p.y))-top};
}
export function withScreenRotation(context,origin,angle,run){
  if(!angle)return run();
  context.save();
  try{context.translate(origin.x,origin.y);context.rotate(angle);context.translate(-origin.x,-origin.y);return run();}
  finally{context.restore();}
}
