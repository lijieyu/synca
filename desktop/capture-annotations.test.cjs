const {test}=require('node:test'),assert=require('node:assert/strict');
const marks=require('./app/capture/annotations.cjs');
test('arrows preserve start/end direction in all axes and include their head in bounds',()=>{
 for(const [from,to] of [[{x:50,y:50},{x:100,y:50}],[{x:50,y:50},{x:50,y:100}],[{x:100,y:100},{x:20,y:20}]]){
  const arrow=marks.arrow(from,to,'#ff453a',3);assert.deepEqual(arrow.from,from);assert.deepEqual(arrow.to,to);
  for(const p of [from,to,...arrow.head]){assert.ok(p.x>=arrow.x&&p.x<=arrow.x+arrow.width);assert.ok(p.y>=arrow.y&&p.y<=arrow.y+arrow.height);}
  const shifted=marks.translate(arrow,12,-5);assert.deepEqual(shifted.to,{x:to.x+12,y:to.y-5});assert.equal(shifted.x,arrow.x+12);
 }
});
test('redaction draws a fully opaque fill and restores canvas state',()=>{
 const calls=[];const c={save:()=>calls.push('save'),restore:()=>calls.push('restore'),fillRect(...a){calls.push([this.fillStyle,this.globalAlpha,...a]);}};
 marks.draw(c,{type:'redact',x:10,y:20,width:100,height:50});assert.deepEqual(calls,['save',['#000000',1,10,20,100,50],'restore']);
});
test('text layout ranges preserve whole grapheme clusters and original offsets',()=>{
 const units=marks.segments('👩‍💻🙂a\n中');assert.deepEqual(units.map(x=>x.segment),['👩‍💻','🙂','a','\n','中']);assert.deepEqual(units.map(x=>x.index),[0,5,7,8,9]);
});
