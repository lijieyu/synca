const test=require('node:test'),assert=require('node:assert/strict');
const {ScrollSession}=require('./app/capture/scroll-session.cjs');
function setup(){let wheels=0,manual=0,kind='appended';const s=new ScrollSession({capture:async()=>({signature:'stable'}),match:async()=>({kind,height:200}),input:{status:async()=>({valid:true,manual,allowed:true}),scroll:async()=>{wheels++;return true;}},notify:()=>{}});return{s,get wheels(){return wheels;},manual:()=>manual++,kind:v=>kind=v};}
test('auto scroll waits for two stable captures, manual input transfers control',async()=>{const t=setup();await t.s.step();assert.equal(t.wheels,0);await t.s.step();assert.equal(t.wheels,1);t.manual();await t.s.step();await t.s.step();assert.equal(t.s.mode,'manual');assert.equal(t.wheels,1);});
test('pause and finish stop injection including in-flight frame',async()=>{const t=setup();await t.s.step();t.s.pause();await t.s.step();assert.equal(t.wheels,0);t.s.resume();let release;t.s.capture=()=>new Promise(r=>release=r);const pending=t.s.step();await new Promise(r=>setImmediate(r));t.s.stop();release({signature:'stable'});await pending;assert.equal(t.wheels,0);});
test('uncertain matches pause, no movement never claims bottom',async()=>{const t=setup();t.kind('uncertain');await t.s.step();await t.s.step();assert.equal(t.s.mode,'manual');assert.equal(t.s.reason,'match');assert.equal(t.wheels,0);const u=setup();u.kind('stationary');for(let i=0;i<12;i++)await u.s.step();assert.equal(u.s.mode,'manual');assert.equal(u.s.reason,'stalled');});
test('invalid target and denied injection stay manual',async()=>{const t=setup();t.s.input.status=async()=>({valid:false,manual:0,allowed:true});await t.s.step();assert.equal(t.s.reason,'target');assert.equal(t.wheels,0);});
test('continuously changing content pauses automatic scrolling instead of waiting forever',async()=>{const t=setup();let n=0;t.s.capture=async()=>({signature:String(++n)});for(let i=0;i<14;i++)await t.s.step();assert.equal(t.s.mode,'manual');assert.equal(t.s.reason,'unstable');assert.equal(t.wheels,0);});
test('permission denied still captures without injecting',async()=>{const t=setup();t.s.input.status=async()=>({valid:true,manual:0,allowed:false});await t.s.step();await t.s.step();assert.equal(t.s.reason,'permission');assert.equal(t.s.height,200);assert.equal(t.wheels,0);});
test('manual scroll during matching suppresses the pending automatic wheel',async()=>{const t=setup();await t.s.step();t.s.match=async()=>{t.manual();return{kind:'appended',height:200};};await t.s.step();assert.equal(t.wheels,0);assert.equal(t.s.reason,'manual');});
test('denied input permission is not masked by the cursor still being on the toolbar',async()=>{
 const t=setup();t.s.input.status=async()=>({valid:false,manual:0,allowed:false});
 await t.s.step();await t.s.step();assert.equal(t.s.reason,'permission');assert.equal(t.wheels,0);
 t.s.input.status=async()=>({valid:true,manual:0,allowed:false});
 await t.s.step();await t.s.step();assert.equal(t.s.height,200);assert.equal(t.wheels,0);
});
test('cropped geometry is published and retained across pause and stationary frames',async()=>{
 const t=setup();let shown;t.s.notify=value=>shown=value;t.s.match=async()=>({kind:'appended',height:180,cropped:true});
 await t.s.step();await t.s.step();assert.equal(shown.cropped,true);assert.equal(shown.height,180);
 t.s.pause();assert.equal(shown.cropped,true);
 t.s.match=async()=>({kind:'stationary',height:180});await t.s.step();await t.s.step();assert.equal(shown.cropped,true);
});
test('automatic capture waits for the selected window to return without repositioning the pointer',async()=>{
 const t=setup();let valid=false;t.s.input.status=async()=>({valid,manual:0,allowed:true});
 await t.s.step();assert.equal(t.s.reason,'target');assert.equal(t.wheels,0);
 valid=true;await t.s.step();await t.s.step();assert.equal(t.wheels,1);
 valid=false;await t.s.step();t.s.pause();valid=true;await t.s.step();await t.s.step();assert.equal(t.wheels,1);
});
test('manual wheel input while outside the target cancels pending automatic continuation',async()=>{
 const t=setup();let valid=false,manual=0;t.s.input.status=async()=>({valid,manual,allowed:true});
 await t.s.step();manual++;await t.s.step();valid=true;await t.s.step();await t.s.step();assert.equal(t.wheels,0);
});
test('manual capture clears stale target warning after returning without restarting auto',async()=>{
 const t=setup();let valid=false;t.s.pause();t.s.input.status=async()=>({valid,manual:0,allowed:true});
 await t.s.step();assert.equal(t.s.reason,'target');valid=true;await t.s.step();await t.s.step();
 assert.equal(t.s.reason,'manual');assert.equal(t.s.mode,'manual');assert.equal(t.s.height,200);assert.equal(t.wheels,0);
});
test('failed match can reconnect manually without resuming automatic injection',async()=>{const t=setup();t.kind('uncertain');await t.s.step();await t.s.step();assert.equal(t.s.reason,'match');t.kind('appended');await t.s.step();assert.equal(t.s.reason,'manual');assert.equal(t.wheels,0);assert.equal(t.s.height,200);});
test('tiny animation after no-scroll pause does not replace the stopped status with mismatch',async()=>{const t=setup();t.s.pause('stalled');t.kind('uncertain');await t.s.step();await t.s.step();assert.equal(t.s.reason,'stalled');assert.equal(t.wheels,0);});
