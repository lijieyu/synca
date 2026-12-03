const test=require('node:test'),assert=require('node:assert/strict');
const {stableFrames}=require('./app/capture/scroll-stability.cjs');
function frame(){return{width:320,height:200,data:Buffer.alloc(320*200*4,120)};}
test('small isolated animation does not prevent capture stability',()=>{const a=frame(),b=frame();for(let y=20;y<30;y++)for(let x=50;x<52;x++)b.data.fill(255,(y*320+x)*4,(y*320+x)*4+3);assert.equal(stableFrames(a,b),true);});
test('moving text or a loading image is not treated as stable',()=>{const a=frame(),b=frame();for(let y=20;y<25;y++)for(let x=20;x<250;x++)b.data.fill(255,(y*320+x)*4,(y*320+x)*4+3);assert.equal(stableFrames(a,b),false);});
test('small antialiasing differences tolerated, dimensions cannot change',()=>{const a=frame(),b=frame();b.data.fill(121);assert.equal(stableFrames(a,b),true);assert.equal(stableFrames(a,{...b,width:321}),false);assert.equal(stableFrames(null,b),false);});
