(function(root){
 const ARROW_WEIGHT=3,ARROW_TAIL_RATIO=.5;
 // Give a collapsed rectangle real bounds so preview, undo and export agree.
 function rectangle(rect,color,stroke){
  const mark={...rect,type:'rectangle',color,stroke};
  if(Math.max(rect.width,rect.height)<2)return mark;
  if(rect.height<=stroke&&rect.width>=rect.height){
   mark.y-=(stroke-rect.height)/2;
   mark.height=stroke;
  }else if(rect.width<=stroke){
   mark.x-=(stroke-rect.width)/2;
   mark.width=stroke;
  }
  return mark;
 }
 function arrow(from,to,color,stroke){
  const angle=Math.atan2(to.y-from.y,to.x-from.x),length=Math.hypot(to.x-from.x,to.y-from.y),ux=Math.cos(angle),uy=Math.sin(angle);
  const weight=stroke*ARROW_WEIGHT;
  const headLength=Math.min(4*weight+2,length*.4),headWidth=Math.min(1.8*weight,length*.24),neckWidth=headWidth/3,tailWidth=neckWidth*ARROW_TAIL_RATIO;
  const point=(along,across)=>({x:from.x+along*ux-across*uy,y:from.y+along*uy+across*ux});
  const head=[point(length-headLength,headWidth),point(length-headLength,-headWidth)];
  const outline=[point(0,tailWidth),point(length-headLength*.72,neckWidth),head[0],{...to},head[1],point(length-headLength*.72,-neckWidth),point(0,-tailWidth)];
  const points=[from,to,...outline],x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y));
  return{type:'arrow',x,y,width:Math.max(...points.map(p=>p.x))-x,height:Math.max(...points.map(p=>p.y))-y,from:{...from},to:{...to},head,outline,color,stroke};
 }
 function translate(mark,dx,dy){
  const moved={...mark,x:mark.x+dx,y:mark.y+dy};
  if(mark.type==='arrow'){const point=p=>({x:p.x+dx,y:p.y+dy});moved.from=point(mark.from);moved.to=point(mark.to);moved.head=mark.head.map(point);moved.outline=mark.outline.map(point);}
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
   c.fillStyle=m.color;c.beginPath();c.moveTo(m.outline[0].x,m.outline[0].y);
   for(const p of m.outline.slice(1))c.lineTo(p.x,p.y);c.closePath();c.fill();
  }else if(m.width<=m.stroke||m.height<=m.stroke){
   c.fillStyle=m.color;c.fillRect(m.x,m.y,m.width,m.height);
  }else{c.strokeStyle=m.color;c.lineWidth=m.stroke;c.strokeRect(m.x+m.stroke/2,m.y+m.stroke/2,Math.max(0,m.width-m.stroke),Math.max(0,m.height-m.stroke));}
  c.restore();
 }
 const api={rectangle,arrow,translate,draw,font,segments};if(typeof module!=='undefined')module.exports=api;else root.captureAnnotations=api;
})(globalThis);
