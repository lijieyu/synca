// Pixel-only matching: no OCR, network, or guessed joins. BGRA/RGBA both work.
const MAX_PIXELS=40000000;
function valid(f){return f&&Number.isInteger(f.width)&&Number.isInteger(f.height)&&f.width>=16&&f.height>=32&&f.width*f.height<=MAX_PIXELS&&f.data?.length===f.width*f.height*4;}
function difference(a,b,shift,columns=24,rowStep=3){
 const {width:w,height:h}=a;let total=0,n=0,variation=0,last=-1;
 for(let y=0;y<h-shift;y+=rowStep)for(let column=1;column<=columns;column++){
  const x=Math.floor(column*w/(columns+1)),i=((y+shift)*w+x)*4,j=(y*w+x)*4;
  for(let c=0;c<3;c++){const v=a.data[i+c];total+=Math.abs(v-b.data[j+c]);if(last>=0)variation+=Math.abs(v-last);last=v;n++;}
 }
 return{error:total/n,variation:variation/n};
}
// Global averages can hide a thin sticky footer. Verify every overlapping pixel
// in small horizontal blocks before accepting a join; tiny font-AA noise is allowed.
function locallyConsistent(a,b,shift){
 const w=a.width;
 for(let y=0;y<a.height-shift;y++)for(let left=0;left<w;left+=32){
  const right=Math.min(w,left+32);let error=0;
  for(let x=left;x<right;x++){const i=((y+shift)*w+x)*4,j=(y*w+x)*4;for(let c=0;c<3;c++)error+=Math.abs(a.data[i+c]-b.data[j+c]);}
  if(error/((right-left)*3)>3)return false;
 }
 return true;
}
class Stitcher{
 constructor({maxPixels=MAX_PIXELS,maxHeight=60000}={}){this.maxPixels=Math.min(MAX_PIXELS,maxPixels);this.maxHeight=Math.min(60000,maxHeight);this.parts=[];this.height=0;this.previous=null;}
 add(frame){
  if(!valid(frame))return{kind:'uncertain'};
  if(!this.previous){if(frame.height>this.maxHeight||frame.width*frame.height>this.maxPixels)return{kind:'limit'};this.previous={...frame,data:Buffer.from(frame.data)};this.parts.push(this.previous.data);this.height=frame.height;return{kind:'initial',height:this.height};}
  const a=this.previous;if(a.width!==frame.width||a.height!==frame.height)return{kind:'uncertain'};
  if(difference(a,frame,0,40,2).error<0.3&&locallyConsistent(a,frame,0))return{kind:'stationary',height:this.height};
  let best={error:Infinity,shift:0},scores=[];
  for(let shift=1;shift<=Math.floor(a.height*0.70);shift++){
   const score={...difference(a,frame,shift),shift};scores.push(score);if(score.error<best.error)best=score;
  }
  const rival=Math.min(...scores.filter(s=>Math.abs(s.shift-best.shift)>2).map(s=>s.error));
  if(best.error>1.5||best.variation<3||rival-best.error<2||difference(a,frame,best.shift,64,1).error>1.5||!locallyConsistent(a,frame,best.shift))return{kind:'uncertain',height:this.height};
  if(this.height+best.shift>this.maxHeight||frame.width*(this.height+best.shift)>this.maxPixels)return{kind:'limit',height:this.height};
  this.parts.push(Buffer.from(frame.data.subarray((frame.height-best.shift)*frame.width*4)));
  this.previous={...frame,data:Buffer.from(frame.data)};this.height+=best.shift;
  return{kind:'appended',height:this.height,shift:best.shift};
 }
 finish(){if(!this.previous)throw Error('No captured frames');return{width:this.previous.width,height:this.height,data:Buffer.concat(this.parts)};}
 clear(){this.parts=[];this.previous=null;this.height=0;}
}
module.exports={Stitcher};
