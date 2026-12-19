const test=require('node:test'),assert=require('node:assert/strict');
const {safeFailure}=require('./app/diagnostics.cjs');
test('main process evidence excludes content and paths',()=>{
 const e=safeFailure('main-exception',new TypeError('private note'),{reason:'secret',exitCode:1},'synca@abc1234');
 const text=JSON.stringify(e);assert.ok(!text.includes('private note'));assert.ok(!text.includes('secret'));assert.ok(!text.includes('/Users/'));
 assert.equal(e.exception.values[0].type,'TypeError');
});
test('exit reasons are allowlisted and do not expose names or service data',()=>{
 const e=safeFailure('child-process-gone',null,{reason:'crashed',name:'private',exitCode:7},'synca@abc1234');
 assert.equal(e.tags.reason,'crashed');assert.ok(!JSON.stringify(e).includes('private'));
});

test('packaged app.asar stack retains usable code coordinates',()=>{
 const error=new Error('secret');error.stack='Error: secret\n    at capture (/Applications/Synca.app/Contents/Resources/app.asar/capture/main.cjs:20:4)';
 const e=safeFailure('main-exception',error,{},'synca@abc1234');
 assert.deepEqual(e.exception.values[0].stacktrace.frames,[{filename:'app:///capture/main.cjs',lineno:20,colno:4,in_app:true}]);
});

test('queued evidence survives failed upload and skips corrupt files on next startup',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
 const {EventEmitter}=require('node:events');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'synca-queue-'));
 const directory=path.join(root,'diagnostics');fs.mkdirSync(directory);
 const bad='0'.repeat(32)+'.json';fs.writeFileSync(path.join(directory,bad),'{broken');
 const valid=safeFailure('main-exception',new Error('private'),{},'synca@abc1234');valid.environment='preview';
 const file=path.join(directory,valid.event_id+'.json');fs.writeFileSync(file,JSON.stringify(valid));
 async function boot(status){
  const app=new EventEmitter();app.isPackaged=true;app.getPath=()=>root;app.whenReady=()=>Promise.resolve();
  let body;
  const context={module:{exports:{}},require,process:new EventEmitter(),URL,AbortSignal,setInterval:()=>({unref(){}}),fetch:async(url,options)=>{body=options.body;return {ok:status===200}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/diagnostics.cjs'),'utf8'),context);
  context.module.exports.installDiagnostics(app,{dsn:'https://public@example.invalid/1',environment:'preview',release:'synca@abc1234'});
  await new Promise(resolve=>setImmediate(resolve));return body;
 }
 try {
  assert.ok(await boot(503));assert.equal(fs.existsSync(file),true);
  assert.equal(fs.existsSync(path.join(directory,bad+'.invalid')),true);
  const body=await boot(200);assert.ok(body.includes(valid.event_id));assert.ok(!body.includes('private'));
  assert.equal(fs.existsSync(file),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('a real fatal exception exits the process and leaves only sanitized retry evidence',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'synca-fatal-'));
 try {
  const script=`const {EventEmitter}=require('node:events');const app=new EventEmitter();app.isPackaged=true;app.getPath=()=>${JSON.stringify(root)};app.whenReady=()=>new Promise(()=>{});require(${JSON.stringify(path.join(__dirname,'app/diagnostics.cjs'))}).installDiagnostics(app,{dsn:'https://public@example.invalid/1',environment:'preview',release:'synca@abc1234'});throw new Error('private fatal value');`;
  const result=spawnSync(process.execPath,['-e',script],{encoding:'utf8'});
  assert.equal(result.status,1);
  const files=fs.readdirSync(path.join(root,'diagnostics'));assert.equal(files.length,1);
  const text=fs.readFileSync(path.join(root,'diagnostics',files[0]),'utf8');
  assert.ok(!text.includes('private fatal value'));assert.equal(JSON.parse(text).tags.kind,'main-exception');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('Mac relaunch reports both builds and build mode without attributing the exit to TestFlight',async t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
 const {EventEmitter}=require('node:events');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'synca-relaunch-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const runs=path.join(root,'diagnostics','runs','preview');
 const runner=require('./app/diagnostic-run.cjs');
 runner.startRun(runs,{release:'synca@abcdef1',environment:'preview',build:'175',boot:'private-boot',pid:42});
 const app=Object.assign(new EventEmitter(),{isPackaged:true,getPath:()=>root,getVersion:()=>'1.0.0',whenReady:()=>Promise.resolve()});
 const proc=Object.assign(new EventEmitter(),{platform:'darwin',resourcesPath:root});
 function localRequire(name){
  if(name==='./build-info.cjs')return {readBuildInfo:()=>({build:'178'})};
  if(name.endsWith('.node'))return {start:()=>'private-boot'};
  if(name==='./diagnostic-run.cjs')return {startRun:(dir,opts)=>runner.startRun(dir,{...opts,isAlive:()=>false})};
  return require(name);
 }
 let body;
 const context={module:{exports:{}},require:localRequire,process:proc,URL,AbortSignal,setInterval:()=>({unref(){}}),fetch:async(_,options)=>{body=options.body;return {ok:true}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/diagnostics.cjs'),'utf8'),context);
 context.module.exports.installDiagnostics(app,{nativeMac:true,dsn:'https://public@example.invalid/1',environment:'preview',release:'synca@abc1234'},'mas-testflight');
 await new Promise(resolve=>setImmediate(resolve));
 const event=JSON.parse(body.split('\n')[2]);
 assert.equal(event.dist,'175');
 assert.equal(event.tags.current_build,'178');
 assert.equal(event.tags.build_change,'upgrade');
 assert.equal(event.tags.boot_change,'same');
 assert.equal(event.tags.current_mode,'mas-testflight');
 assert.equal(event.tags.reason,'unknown');
 assert.ok(!body.includes('private-boot'));
 app.emit('quit');
 assert.deepEqual(fs.readdirSync(runs),[]);
});
