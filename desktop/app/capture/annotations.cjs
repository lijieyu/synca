(function(root){
 function arrow(from,to,color,stroke){
  const angle=Math.atan2(to.y-from.y,to.x-from.x),length=Math.hypot(to.x-from.x,to.y-from.y);
  const size=Math.min(12+stroke*2,length*.5),spread=Math.PI/6;
  const head=[-spread,spread].map(offset=>({x:to.x-size*Math.cos(angle+offset),y:to.y-size*Math.sin(angle+offset)}));
  const points=[from,to,...head],pad=stroke/2,x=Math.min(...points.map(p=>p.x))-pad,y=Math.min(...points.map(p=>p.y))-pad;
  return{type:'arrow',x,y,width:Math.max(...points.map(p=>p.x))+pad-x,height:Math.max(...points.map(p=>p.y))+pad-y,from:{...from},to:{...to},head,color,stroke};
 }
 function translate(mark,dx,dy){
  const moved={...mark,x:mark.x+dx,y:mark.y+dy};
  if(mark.type==='arrow'){const point=p=>({x:p.x+dx,y:p.y+dy});moved.from=point(mark.from);moved.to=point(mark.to);moved.head=mark.head.map(point);}
  return moved;
 }
 const font=size=>`${size}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
 const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
 const segments=text=>Array.from(segmenter.segment(text));
 const MOSAIC_CELL=12,mosaics=new WeakMap();
 function mosaic(mark,source){
  const cached=mosaics.get(mark);if(cached?.image===source.image)return cached.tile;
  const tile=document.createElement('canvas');tile.width=Math.max(1,Math.ceil(mark.width/MOSAIC_CELL));tile.height=Math.max(1,Math.ceil(mark.height/MOSAIC_CELL));
  const sample=tile.getContext('2d');sample.imageSmoothingEnabled=true;sample.imageSmoothingQuality='high';
  sample.drawImage(source.image,mark.x*source.scaleX,mark.y*source.scaleY,mark.width*source.scaleX,mark.height*source.scaleY,0,0,tile.width,tile.height);
  mosaics.set(mark,{image:source.image,tile});return tile;
 }
 function draw(c,m,source){
  c.save();c.globalAlpha=1;
  if(m.type==='redact'){const tile=mosaic(m,source);c.imageSmoothingEnabled=false;c.drawImage(tile,m.x,m.y,m.width,m.height);}
  else if(m.type==='text'){c.font=font(m.fontSize);c.textBaseline='top';c.fillStyle=m.color;for(let i=0;i<m.lines.length;i++)c.fillText(m.lines[i],m.x,m.y+i*m.lineHeight);}
  else if(m.type==='arrow'){
   c.strokeStyle=m.color;c.fillStyle=m.color;c.lineWidth=m.stroke;c.lineCap='round';c.lineJoin='round';
   c.beginPath();c.moveTo(m.from.x,m.from.y);c.lineTo(m.to.x,m.to.y);c.stroke();
   c.beginPath();c.moveTo(m.to.x,m.to.y);for(const p of m.head)c.lineTo(p.x,p.y);c.closePath();c.fill();
  }else{c.strokeStyle=m.color;c.lineWidth=m.stroke;c.strokeRect(m.x+m.stroke/2,m.y+m.stroke/2,Math.max(0,m.width-m.stroke),Math.max(0,m.height-m.stroke));}
  c.restore();
 }
 const api={arrow,translate,draw,font,segments};if(typeof module!=='undefined')module.exports=api;else root.captureAnnotations=api;
})(globalThis);
