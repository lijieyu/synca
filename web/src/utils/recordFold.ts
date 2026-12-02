export const RECORD_IMAGE_HEIGHT=450;
export const MIXED_RECORD_HEIGHT=675;
const PREVIEW_LINES=6;
const TAIL_LINES=3;
/** Threshold and preview are deliberately independent; image-only records never fold. */
export function recordFoldHeight(kind:'text'|'images'|'mixed',height:number,lineHeight:number):number|null {
 if(kind==='images')return null;
 const line=Number.isFinite(lineHeight)&&lineHeight>0?lineHeight:23.1;
 const threshold=(kind==='text'?RECORD_IMAGE_HEIGHT:MIXED_RECORD_HEIGHT)+TAIL_LINES*line;
 return height>threshold?PREVIEW_LINES*line:null;
}
