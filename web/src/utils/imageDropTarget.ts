type Box={top:number;bottom:number;left:number;right:number};
/** The full image height is an inline target. New rows require actual outside whitespace. */
export function imageRowDrop(rows:readonly Box[],point:{x:number;y:number}):{row:number;mode:'inside'|'before'|'after'}|null {
 const inside=rows.map((box,row)=>({box,row})).filter(({box})=>point.y>=box.top&&point.y<=box.bottom)
  .sort((a,b)=>Math.max(a.box.left-point.x,point.x-a.box.right,0)-Math.max(b.box.left-point.x,point.x-b.box.right,0))[0];
 if(inside)return {row:inside.row,mode:'inside'};
 const nearest=rows.map((box,row)=>({row,mode:point.y<box.top?'before' as const:'after' as const,distance:Math.min(Math.abs(point.y-box.top),Math.abs(point.y-box.bottom))})).sort((a,b)=>a.distance-b.distance)[0];
 return nearest&&nearest.distance<=12?{row:nearest.row,mode:nearest.mode}:null;
}
