const {test}=require('node:test'),assert=require('node:assert/strict');
const marks=require('./app/capture/annotations.cjs');
test('arrows preserve start/end direction in all axes and include their head in bounds',()=>{
 for(const [from,to] of [[{x:50,y:50},{x:100,y:50}],[{x:50,y:50},{x:50,y:100}],[{x:100,y:100},{x:20,y:20}]]){
  const arrow=marks.arrow(from,to,'#ff453a',3);assert.deepEqual(arrow.from,from);assert.deepEqual(arrow.to,to);
  for(const p of [from,to,...arrow.head]){assert.ok(p.x>=arrow.x&&p.x<=arrow.x+arrow.width);assert.ok(p.y>=arrow.y&&p.y<=arrow.y+arrow.height);}
  const shifted=marks.translate(arrow,12,-5);assert.deepEqual(shifted.to,{x:to.x+12,y:to.y-5});assert.equal(shifted.x,arrow.x+12);
 }
});
test('text layout ranges preserve whole grapheme clusters and original offsets',()=>{
 const units=marks.segments('👩‍💻🙂a\n中');assert.deepEqual(units.map(x=>x.segment),['👩‍💻','🙂','a','\n','中']);assert.deepEqual(units.map(x=>x.index),[0,5,7,8,9]);
});
test('arrow silhouette has a tapered stem and a wider symmetrical head without a round tip overshoot',()=>{
 for(const length of [6,40,200])for(const stroke of [2,3,5]){
  const mark=marks.arrow({x:10,y:50},{x:10+length,y:50},'#ff453a',stroke);
  assert.equal(mark.outline?.length,7,'one continuous arrow silhouette');
  const [tail,neck,wing,tip,otherWing,otherNeck,otherTail]=mark.outline;
  assert.deepEqual(tip,mark.to);
  assert.ok(Math.abs(tail.y-50)<Math.abs(neck.y-50),'stem widens toward the head');
  assert.ok(Math.abs(wing.y-50)>Math.abs(neck.y-50),'head stays wider than the stem');
  for(const [a,b] of [[tail,otherTail],[neck,otherNeck],[wing,otherWing]]){assert.equal(a.x,b.x);assert.equal(a.y+b.y,100);}
  for(const p of mark.outline)assert.ok(p.x>=10&&p.x<=10+length,'silhouette stays within drag endpoints');
  const moved=marks.translate(mark,12,-8);assert.deepEqual(moved.outline,mark.outline.map(p=>({x:p.x+12,y:p.y-8})));
 }
});
test('default arrow has a substantial stem and tail for readable screenshot annotations',()=>{
 const {outline}=marks.arrow({x:20,y:100},{x:260,y:100},'#ff453a',3);
 assert.ok(outline[1].y-outline[5].y>=10,'default stem is visibly bold');
 assert.ok(outline[0].y-outline[6].y>=5,'tail is not a hairline');
 assert.ok(outline[2].y-outline[4].y>=30,'head scales together with the stem');
});
test('thin rectangles stay centered at each stroke width and clip at the capture edge',()=>{
 const {intersection}=require('./app/capture/geometry.cjs');
 const {validateSelection}=require('./app/capture/selection.cjs');
 const rect={x:0,y:0,width:200,height:100};
 for(const stroke of [2,3,5]){
  const color='#a56eff';
  const line=marks.rectangle({x:10,y:0,width:150,height:0},color,stroke);
  assert.equal(line.y,-stroke/2);
  assert.equal(line.height,stroke);
  const visible={...intersection(line,rect),stroke,color};
  assert.equal(visible.height,stroke/2);
  validateSelection({rect,marks:[visible]},rect);
  const moved=marks.translate(line,20,15);
  assert.equal(moved.y+stroke/2,15);
  const box={x:20,y:10,width:55,height:35};
  assert.deepEqual(marks.rectangle(box,color,stroke),{...box,type:'rectangle',color,stroke});
 }
});
