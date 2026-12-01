const test=require('node:test'),assert=require('node:assert/strict');
const {Stitcher}=require('./app/capture/scroll-stitch.cjs');
function frame(start,height=120,width=90){const data=Buffer.alloc(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){let v=((y+start)*2654435761+x*2246822519)>>>0;v^=v>>>13;const i=(y*width+x)*4;data[i]=v&255;data[i+1]=(v>>>8)&255;data[i+2]=(v>>>16)&255;data[i+3]=255;}return{data,width,height};}
test('joins overlapping captures without losing or duplicating pixels',()=>{const s=new Stitcher();assert.equal(s.add(frame(0)).kind,'initial');assert.equal(s.add(frame(37)).kind,'appended');assert.equal(s.add(frame(80)).kind,'appended');assert.deepEqual(s.finish(),frame(0,200));});
test('stationary frames do not grow output',()=>{const s=new Stitcher();s.add(frame(0));assert.equal(s.add(frame(0)).kind,'stationary');assert.equal(s.height,120);});
test('mismatch preserves last successful image',()=>{const s=new Stitcher();s.add(frame(0));assert.equal(s.add(frame(500)).kind,'uncertain');assert.deepEqual(s.finish(),frame(0));assert.equal(s.add(frame(25)).kind,'appended');});
test('flat and repeated patterns are rejected rather than guessed',()=>{const f=frame(0);f.data.fill(255);const s=new Stitcher();s.add(f);const g=frame(0);for(let y=0;y<120;y++)for(let x=0;x<90;x++){let i=(y*90+x)*4;g.data.fill(y%10<5?0:255,i,i+4);}assert.equal(s.add(g).kind,'uncertain');});
test('output budget and geometry changes never corrupt accepted data',()=>{const s=new Stitcher({maxPixels:90*140});s.add(frame(0));assert.equal(s.add(frame(40)).kind,'limit');assert.equal(s.add(frame(20,121)).kind,'uncertain');assert.deepEqual(s.finish(),frame(0));});
test('reverse scrolling is not appended',()=>{const s=new Stitcher();s.add(frame(40));assert.equal(s.add(frame(0)).kind,'uncertain');});
module.exports={frame};
