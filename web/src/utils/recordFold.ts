export const RECORD_IMAGE_HEIGHT=450;
export const MIXED_RECORD_HEIGHT=675;
const BLOCK_GAP=12;
export function captionFoldHeight(firstRowHeight:number):number {
 return Math.max(54,Math.min(RECORD_IMAGE_HEIGHT,MIXED_RECORD_HEIGHT-firstRowHeight-BLOCK_GAP));
}
/** Never split an image row, including flex rows produced by a narrow viewport. */
export function recordFoldHeight(kind:'text'|'images'|'mixed',height:number,rows:readonly {top:number;bottom:number}[]):number|null {
 if(kind==='images')return null;
 let limit=kind==='text'?RECORD_IMAGE_HEIGHT:MIXED_RECORD_HEIGHT;
 if(kind==='mixed')for(let i=0;i<rows.length;i++){
  const row=rows[i];
  if(row.top<limit&&row.bottom>limit){limit=i===0?row.bottom:(rows[i-1]?.bottom??row.top);break;}
 }
 return height>limit+1?limit:null;
}
