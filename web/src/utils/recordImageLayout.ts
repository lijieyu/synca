export const RECORD_IMAGE_MIN_WIDTH=128;
/** Pack in order, shrinking a candidate row by one common factor before starting another. */
export function recordImageLayout(originals:readonly number[],available:number,gap:number):number[][] {
 if(available<=0||!Number.isFinite(available))return [];
 const widths=originals.map(width=>Number.isFinite(width)&&width>0?width:160);
 const result:number[][]=[];let row:number[]=[];
 const scale=(items:readonly number[])=>Math.min(1,Math.max(0,available-gap*(items.length-1))/items.reduce((a,b)=>a+b,0));
 const flush=()=>{if(row.length){const factor=scale(row);result.push(row.map(w=>w*factor));row=[];}};
 for(const width of widths){
  const candidate=[...row,width],factor=scale(candidate);
  if(row.length&&candidate.some(w=>w*factor+0.001<Math.min(w,RECORD_IMAGE_MIN_WIDTH)))flush();
  row.push(width);
 }
 flush();return result;
}
