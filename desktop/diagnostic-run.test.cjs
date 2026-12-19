const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {startRun}=require('./app/diagnostic-run.cjs');
function fixture(){const directory=fs.mkdtempSync(path.join(os.tmpdir(),'synca-run-'));return {directory,options:{release:'synca@abcdef1',environment:'preview',build:'162',pid:42,isAlive:()=>false,boot:'boot-a'},cleanup(){fs.rmSync(directory,{recursive:true,force:true});}};}
test('clean quit leaves no interruption; cancelled quit is not a clean exit',()=>{const f=fixture();try{const a=startRun(f.directory,f.options);a.finish();const b=startRun(f.directory,f.options);assert.deepEqual(b.interrupted,[]);b.finish();}finally{f.cleanup();}});
test('orphan retains old build/release, unknown cause and gets acknowledged only after queue accepts it',()=>{const f=fixture();try{startRun(f.directory,f.options);const b=startRun(f.directory,{...f.options,release:'synca@bbbbbbb',build:'163'});assert.equal(b.interrupted.length,1);assert.equal(b.interrupted[0].release,'synca@abcdef1');assert.equal(b.interrupted[0].build,'162');assert.equal(b.interrupted[0].reason,'unknown');b.finish();const c=startRun(f.directory,f.options);assert.equal(c.interrupted.length,1);c.acknowledge(c.interrupted[0]);c.finish();assert.equal(startRun(f.directory,f.options).interrupted.length,0);}finally{f.cleanup();}});
test('live overlap stays untouched; prior boot does not confuse a reused PID',()=>{const f=fixture();try{startRun(f.directory,f.options);const b=startRun(f.directory,{...f.options,pid:43,isAlive:()=>true});assert.equal(b.interrupted.length,0);b.finish();const c=startRun(f.directory,{...f.options,boot:'boot-b',isAlive:()=>true});assert.equal(c.interrupted.length,1);}finally{f.cleanup();}});
test('malformed and foreign-environment state is ignored; only allowlisted fields survive',()=>{const f=fixture();try{fs.writeFileSync(path.join(f.directory,'broken.json'),'{');startRun(f.directory,{...f.options,environment:'production'});const r=startRun(f.directory,f.options);assert.equal(r.interrupted.length,0);r.finish();assert.ok(!JSON.stringify(r).includes('private note'));}finally{f.cleanup();}});
test('unknown boot identity never marks a live overlapping instance interrupted',()=>{const f=fixture();try{startRun(f.directory,f.options);const b=startRun(f.directory,{...f.options,pid:43,boot:'unknown',isAlive:()=>true});assert.equal(b.interrupted.length,0);}finally{f.cleanup();}});
test('40 corrupt markers cannot permanently disable run tracking',()=>{const f=fixture();try{const {randomUUID}=require('node:crypto');for(let i=0;i<40;i++)fs.writeFileSync(path.join(f.directory,randomUUID()+'.json'),'{');startRun(f.directory,f.options);const b=startRun(f.directory,f.options);assert.equal(b.interrupted.length,1);assert.ok(fs.readdirSync(f.directory).length<=40);}finally{f.cleanup();}});
test('a full valid backlog reserves current tracking as soon as one queued interruption is accepted',()=>{const f=fixture();try{for(let i=0;i<40;i++)startRun(f.directory,{...f.options,pid:100+i});const current=startRun(f.directory,{...f.options,pid:999});assert.equal(current.interrupted.length,40);current.acknowledge(current.interrupted[0]);assert.ok(fs.readdirSync(f.directory).some(n=>JSON.parse(fs.readFileSync(path.join(f.directory,n))).pid===999));current.finish();}finally{f.cleanup();}});
test('separates build changes from reboots without exposing boot IDs',()=>{
 for(const [build,boot,change,reboot] of [['163','boot-a','upgrade','same'],['162','boot-b','same','changed'],['161','unknown','downgrade','unknown'],['','boot-a','unknown','same']]){
  const f=fixture();
  try{
   startRun(f.directory,f.options);
   const [event]=startRun(f.directory,{...f.options,build,boot}).interrupted;
   assert.equal(event.buildChange,change);
   assert.equal(event.bootChange,reboot);
   assert.equal(event.reason,'unknown');
   assert.ok(!JSON.stringify(event).includes('boot-a'));
  }finally{f.cleanup();}
 }
});
