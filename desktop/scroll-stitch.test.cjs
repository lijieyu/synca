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
test('height limit protects PNG preview even for narrow long regions',()=>{const s=new Stitcher({maxHeight:140});s.add(frame(0));assert.equal(s.add(frame(40)).kind,'limit');assert.deepEqual(s.finish(),frame(0));});
test('a thin fixed footer is cropped rather than copied into the result',()=>{const s=new Stitcher();const a=frame(0,600,180),b=frame(120,600,180);for(const f of [a,b])for(let y=597;y<600;y++)for(let x=0;x<180;x++){const i=(y*180+x)*4;f.data[i]=f.data[i+1]=f.data[i+2]=128;}s.add(a);assert.equal(s.add(b).kind,'appended');assert.equal(s.height,717);assert.deepEqual(s.finish(),frame(0,717,180));});
test('movement between sampled columns is not mistaken for a stationary page',()=>{
 const a=frame(0,120,1000);a.data.fill(255);
 const b={...a,data:Buffer.from(a.data)};
 // A narrow changing column falls between all 40 stationary sample positions.
 for(let y=20;y<100;y++)for(let x=1;x<9;x++){
  const i=(y*a.width+x)*4;b.data[i]=b.data[i+1]=b.data[i+2]=0;
 }
 const s=new Stitcher();s.add(a);
 assert.equal(s.add(b).kind,'uncertain');
 assert.deepEqual(s.finish(),a);
});

function cropped(f,r){const data=Buffer.alloc(r.width*r.height*4);for(let y=0;y<r.height;y++)f.data.copy(data,y*r.width*4,((y+r.y)*f.width+r.x)*4,((y+r.y)*f.width+r.x+r.width)*4);return{width:r.width,height:r.height,data};}
function withFixedEdges(start,r){const f=frame(start,200,240),fixed=frame(900,200,240);for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++)if(x<r.x||x>=r.x+r.width||y<r.y||y>=r.y+r.height){const i=(y*f.width+x)*4;fixed.data.copy(f.data,i,i,i+4);}return f;}
for(const [name,r] of Object.entries({sidebar:{x:45,y:0,width:195,height:200},bars:{x:0,y:20,width:240,height:160},combined:{x:35,y:15,width:170,height:165}}))test(`fixed ${name} is removed once, continuous content stays pixel exact`,()=>{
 const s=new Stitcher();s.add(withFixedEdges(0,r));const joined=s.add(withFixedEdges(35,r));assert.equal(joined.kind,'appended');assert.equal(joined.cropped,true);assert.equal(s.add(withFixedEdges(70,r)).kind,'appended');
 assert.deepEqual(s.finish(),cropped(frame(0,270,240),{...r,height:r.height+70}));
});
test('floating obstruction is never mistaken for an edge to crop',()=>{
 const s=new Stitcher(),a=frame(0,200,240),b=frame(35,200,240);
 for(const f of [a,b])for(let y=80;y<100;y++)for(let x=100;x<120;x++)f.data.fill(128,(y*240+x)*4,(y*240+x)*4+3);
 s.add(a);assert.equal(s.add(b).kind,'uncertain');assert.deepEqual(s.finish(),a);
});
test('failed crop candidate does not mutate accepted pixels',()=>{
 const r={x:45,y:0,width:195,height:200},s=new Stitcher(),a=withFixedEdges(0,r);s.add(a);assert.equal(s.add(withFixedEdges(500,r)).kind,'uncertain');assert.deepEqual(s.finish(),a);
});
test('new fixed content after accepted joins never recrops the existing result',()=>{
 const s=new Stitcher();s.add(frame(0,200,240));s.add(frame(35,200,240));const before=s.finish();
 assert.equal(s.add(withFixedEdges(70,{x:45,y:0,width:195,height:200})).kind,'uncertain');assert.deepEqual(s.finish(),before);
});
test('crop cannot evade height limits or alter output on budget failure',()=>{
 const r={x:45,y:0,width:195,height:200},s=new Stitcher({maxHeight:210}),a=withFixedEdges(0,r);s.add(a);assert.equal(s.add(withFixedEdges(35,r)).kind,'limit');assert.deepEqual(s.finish(),a);
});
test('thumbnail represents accepted output only and stays bounded',()=>{const s=new Stitcher();s.add(frame(0));s.add(frame(37));const a=s.thumbnail();assert.ok(a.width<=144&&a.height<=4096);assert.equal(a.data.length,a.width*a.height*4);s.add(frame(500));assert.deepEqual(s.thumbnail(),a);});
test('tiny animated patch in a large overlap does not reject a unique correct join',()=>{const s=new Stitcher(),a=frame(0,600,300),b=frame(80,600,300);for(let y=100;y<110;y++)for(let x=150;x<152;x++)b.data.fill(255,(y*300+x)*4,(y*300+x)*4+3);s.add(a);assert.equal(s.add(b).kind,'appended');assert.equal(s.height,680);assert.deepEqual(s.finish(),frame(0,680,300));});
