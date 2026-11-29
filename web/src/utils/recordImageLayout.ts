export const RECORD_IMAGE_MIN_WIDTH=128;
/** Pack in order, shrinking a candidate row by one common factor before starting another. */
export function recordImageLayout(originals:readonly number[],available:number,gap:number):number[][] {
 if(available<=0||!Number.isFinite(available))return [];
 const widths=originals.map(width=>Number.isFinite(width)&&width>0?width:160);
 const result:number[][]=[];let row:number[]=[];
 const scale=(items:readonly number[])=>Math.min(1,Math.max(0,available-gap*(items.length-1))/items.reduce((a,b)=>a+b,0));
 const flush=()=>{if(row.length){result.push(row);row=[];}};
 for(const width of widths){
  const candidate=[...row,width],factor=scale(candidate);
  if(row.length&&candidate.some(w=>w*factor+0.001<Math.min(w,RECORD_IMAGE_MIN_WIDTH)))flush();
  row.push(width);
 }
 flush();
 // All rows share the tightest scale; a sparse final row must not grow again.
 const factor=Math.min(1,...result.map(scale));
 const adjusted=widths.map(w=>Math.min(available,Math.max(Math.min(w,RECORD_IMAGE_MIN_WIDTH),w*factor)));
 const packed:number[][]=[];let used=0;
 for(const width of adjusted){if(!packed.length||used+gap+width>available+.001){packed.push([width]);used=width;}else{packed[packed.length-1].push(width);used+=gap+width;}}
 return packed;
}
