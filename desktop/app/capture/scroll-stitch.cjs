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
// Only consider edge-connected, pixel-stationary bands. The remaining rectangle
// must independently pass the same unique-offset and full-pixel join checks.
function movingBounds(a,b){
 let left=a.width,top=a.height,right=-1,bottom=-1;
 for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){
  const i=(y*a.width+x)*4;
  if(Math.abs(a.data[i]-b.data[i])>3||Math.abs(a.data[i+1]-b.data[i+1])>3||Math.abs(a.data[i+2]-b.data[i+2])>3){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 }
 const width=right-left+1,height=bottom-top+1;
 if(width<32||height<64||width*height<a.width*a.height/4||width===a.width&&height===a.height)return null;
 return{x:left,y:top,width,height};
}
function crop(frame,r){
 const data=Buffer.alloc(r.width*r.height*4);
 for(let y=0;y<r.height;y++)Buffer.from(frame.data.buffer,frame.data.byteOffset+((y+r.y)*frame.width+r.x)*4,r.width*4).copy(data,y*r.width*4);
 return{width:r.width,height:r.height,data};
}
function offset(a,b){
 let best={error:Infinity,shift:0},scores=[];
 for(let shift=1;shift<=Math.floor(a.height*0.70);shift++){
  const score={...difference(a,b,shift),shift};scores.push(score);if(score.error<best.error)best=score;
 }
 const rival=Math.min(...scores.filter(s=>Math.abs(s.shift-best.shift)>2).map(s=>s.error));
 if(best.error>1.5||best.variation<3||rival-best.error<2||difference(a,b,best.shift,64,1).error>1.5||!locallyConsistent(a,b,best.shift))return 0;
 return best.shift;
}
class Stitcher{
 constructor({maxPixels=MAX_PIXELS,maxHeight=60000}={}){this.maxPixels=Math.min(MAX_PIXELS,maxPixels);this.maxHeight=Math.min(60000,maxHeight);this.clear();}
 add(raw){
  if(!valid(raw))return{kind:'uncertain'};
  if(!this.previous){if(raw.height>this.maxHeight||raw.width*raw.height>this.maxPixels)return{kind:'limit'};this.source={width:raw.width,height:raw.height};this.previous={...raw,data:Buffer.from(raw.data)};this.parts.push(this.previous.data);this.height=raw.height;return{kind:'initial',height:this.height};}
  if(raw.width!==this.source.width||raw.height!==this.source.height)return{kind:'uncertain',height:this.height};
  let frame=this.bounds?crop(raw,this.bounds):raw,a=this.previous;
  if(difference(a,frame,0,40,2).error<0.3&&locallyConsistent(a,frame,0))return{kind:'stationary',height:this.height,cropped:Boolean(this.bounds)};
  let shift=offset(a,frame),candidate=null;
  // Establish geometry before the first join only. Never retroactively remove
  // already captured content when a new sticky element appears mid-session.
  if(!shift&&!this.bounds&&this.parts.length===1){
   candidate=movingBounds(a,frame);
   if(candidate){
    // Try one axis first so an unrelated unchanged margin stays untouched.
    const options=[{x:candidate.x,y:0,width:candidate.width,height:a.height},{x:0,y:candidate.y,width:a.width,height:candidate.height},candidate];
    for(const r of options){const first=crop(a,r),next=crop(frame,r);shift=offset(first,next);if(shift){candidate=r;a=first;frame=next;break;}}
   }
  }
  if(!shift)return{kind:'uncertain',height:this.height};
  const height=(candidate?a.height:this.height)+shift;
  if(height>this.maxHeight||frame.width*height>this.maxPixels)return{kind:'limit',height:this.height};
  if(candidate){this.bounds=candidate;this.parts=[a.data];}
  this.parts.push(Buffer.from(frame.data.subarray((frame.height-shift)*frame.width*4)));
  this.previous={...frame,data:Buffer.from(frame.data)};this.height=height;
  return{kind:'appended',height:this.height,shift,cropped:Boolean(this.bounds)};
 }
 finish(){if(!this.previous)throw Error('No captured frames');return{width:this.previous.width,height:this.height,data:Buffer.concat(this.parts)};}
 clear(){this.parts=[];this.previous=null;this.height=0;this.bounds=null;this.source=null;}
}
module.exports={Stitcher};
