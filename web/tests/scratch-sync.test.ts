import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ScratchSyncCoordinator, ScratchFailureWindow, editedScratchDraft, type ScratchSyncState} from '../src/utils/scratchSync.ts';
import {acceptedDraft,remoteDraft,mergedConflictDraft,type ScratchDraft,type ScratchDocument} from '../src/utils/scratchpad.ts';

function fixture() {
 const state:ScratchSyncState={draft:{content:'base',revision:1,dirty:false,updatedAt:'2026-11-29T01:00:00Z'},active:true,visible:true,composing:false,blocked:false,valid:true,localSaved:true};
 let revision=1,body='base',versionCalls=0,bodyCalls=0;const saves:string[]=[],feedback:string[]=[];
 const io={state:()=>state,reconcile:(remote:ScratchDocument)=>{const result=mergedConflictDraft(state.draft,remote);if(result)state.draft=result;return !!result;},persist:(draft:ScratchDraft)=>{state.draft=draft;},version:async()=>{versionCalls++;return{revision,updatedAt:'2026-11-29T01:00:00Z'};},read:async()=>{bodyCalls++;return{content:body,revision};},save:async(draft:ScratchDraft)=>{saves.push(draft.content);body=draft.content;return{content:body,revision:++revision,updatedAt:'2026-11-29T02:00:00Z'};},accept:(sent:string,remote:ScratchDraft)=>{state.draft=acceptedDraft(state.draft,sent,remote);},receive:(remote:ScratchDraft)=>{state.draft=remoteDraft(state.draft,remote);},failure:()=>false,success:()=>{},feedback:(result:string)=>{feedback.push(result);}};
 const sync=new ScratchSyncCoordinator(io);
 return {state,io,sync,saves,feedback,remote:(content:string)=>{body=content;revision++;},counts:()=>({versionCalls,bodyCalls})};
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('clean foreground checks only revision; downloads changed body and preserves unchanged timestamp',async()=>{
 const f=fixture();await f.sync.request();assert.deepEqual(f.counts(),{versionCalls:1,bodyCalls:0});assert.equal(f.state.draft.updatedAt,'2026-11-29T01:00:00Z');
 f.remote('remote');await f.sync.request();assert.equal(f.state.draft.content,'remote');assert.equal(f.counts().bodyCalls,1);
});
test('inactive or hidden clean notes do not poll; dirty notes retry and return checks immediately',async()=>{
 const f=fixture();f.state.active=false;await f.sync.request();f.state.active=true;f.state.visible=false;await f.sync.request();assert.equal(f.counts().versionCalls,0);
 f.state.draft={...f.state.draft,content:'offline draft',dirty:true};await f.sync.request();assert.deepEqual(f.saves,['offline draft']);f.state.visible=true;await f.sync.request();assert.equal(f.counts().versionCalls,1);
});
test('manual request during in-flight save waits for newer edits acknowledgment before success',async()=>{
 const f=fixture();let release:()=>void=()=>{};const save=f.io.save;f.io.save=async draft=>{await new Promise<void>(resolve=>{release=resolve;});return save(draft);};
 f.state.draft={...f.state.draft,content:'one',dirty:true};const first=f.sync.request();await flush();f.state.draft={...f.state.draft,content:'two',dirty:true};void f.sync.request(true);assert.deepEqual(f.feedback,[]);release();await flush();assert.deepEqual(f.feedback,[]);release();await first;
 assert.deepEqual(f.saves,['one','two']);assert.deepEqual(f.feedback,['saved']);assert.equal(f.state.draft.dirty,false);
});
test('manual request during IME waits for final document and never reports premature success',async()=>{
 const f=fixture();f.state.composing=true;void f.sync.request(true);assert.deepEqual(f.feedback,[]);assert.equal(f.counts().versionCalls,0);
 f.state.draft={...f.state.draft,content:'输入完成',dirty:true};f.state.composing=false;await f.sync.request();assert.deepEqual(f.saves,['输入完成']);assert.deepEqual(f.feedback,['saved']);
});
test('manual unchanged note confirms latest; network failure and local failure never report success',async()=>{
 const f=fixture();await f.sync.request(true);assert.deepEqual(f.feedback,['latest']);f.feedback.length=0;f.io.version=async()=>{throw Error('offline');};await f.sync.request(true);assert.deepEqual(f.feedback,['failed']);
 const local=fixture();local.state.localSaved=false;await local.sync.request(true);assert.deepEqual(local.feedback,['local-error']);
});
test('session changes discard response and queued manual feedback',async()=>{
 const f=fixture();f.io.version=async()=>{f.state.valid=false;return{revision:9,updatedAt:null};};await f.sync.request(true);assert.equal(f.counts().bodyCalls,0);assert.deepEqual(f.feedback,[]);assert.equal(f.state.draft.content,'base');
});
test('editing while a clean version request runs uploads new content before manual success',async()=>{
 const f=fixture();f.io.version=async()=>{f.state.draft={...f.state.draft,content:'typed during check',dirty:true};return{revision:1,updatedAt:null};};await f.sync.request(true);assert.deepEqual(f.saves,['typed during check']);assert.deepEqual(f.feedback,['saved']);
});
test('blocked conflict never claims save, resumable merge retries a manual save',async()=>{
 const f=fixture();f.state.blocked=true;await f.sync.request(true);assert.deepEqual(f.feedback,['conflict']);
 const merged=fixture();merged.state.draft={...merged.state.draft,dirty:true};let conflict=true;const save=merged.io.save;merged.io.save=async draft=>{if(conflict){conflict=false;throw Error('merge');}return save(draft);};merged.io.failure=()=>true;await merged.sync.request(true);assert.deepEqual(merged.feedback,['saved']);
});
test('ordinary errors require 60 continuous seconds; recovery resets grace window',()=>{
 const grace=new ScratchFailureWindow();grace.fail(1000);assert.equal(grace.visible(60999),false);grace.fail(50000);assert.equal(grace.visible(61000),true);grace.recover();assert.equal(grace.visible(100000),false);grace.fail(100001);assert.equal(grace.visible(160000),false);
});
test('conflict arriving during IME keeps manual request pending until composition resolves',async()=>{
 const f=fixture();f.state.draft={...f.state.draft,dirty:true};const save=f.io.save;let first=true;
 f.io.save=async draft=>{if(first){first=false;f.state.composing=true;throw Error('deferred conflict');}return save(draft);};
 await f.sync.request(true);assert.deepEqual(f.feedback,[]);f.state.composing=false;await f.sync.request();assert.deepEqual(f.feedback,['saved']);
});

test('returning to confirmed content before autosave clears dirty state without changing saved time',()=>{
 const original={content:'confirmed',revision:3,updatedAt:'2026-11-29T01:00:00Z',dirty:false};
 const changed=editedScratchDraft(original,'temporary');assert.equal(changed.dirty,true);
 const undone=editedScratchDraft(changed,'confirmed');assert.equal(undone.dirty,false);assert.equal(undone.updatedAt,'2026-11-29T01:00:00Z');
 assert.equal(editedScratchDraft(original,'confirmed'),original);
});
test('inactive dirty notes retry a failed upload and autosave never emits a toast',async()=>{
 const f=fixture();f.state.active=false;f.state.visible=false;f.state.draft={...f.state.draft,content:'offline',dirty:true};
 const save=f.io.save;let failed=false;f.io.save=async draft=>{if(!failed){failed=true;throw Error('offline');}return save(draft);};
 await f.sync.request();assert.equal(f.state.draft.dirty,true);await f.sync.request();assert.equal(f.state.draft.dirty,false);assert.deepEqual(f.saves,['offline']);assert.deepEqual(f.feedback,[]);
});
test('account replacement during upload cannot apply old response or show success',async()=>{
 const f=fixture();f.state.draft={...f.state.draft,content:'private draft',dirty:true};const save=f.io.save;
 f.io.save=async draft=>{const remote=await save(draft);f.state.valid=false;return remote;};await f.sync.request(true);
 assert.equal(f.state.draft.revision,1);assert.equal(f.state.draft.dirty,true);assert.deepEqual(f.feedback,[]);
});

test('a lost save response cannot erase a later undo, including after a restart',async()=>{
 const f=fixture();
 f.state.draft=editedScratchDraft(f.state.draft,'baseX');
 f.io.save=async()=>{
  f.state.draft=editedScratchDraft(f.state.draft,'base');
  throw new Error('lost acknowledgement');
 };
 await f.sync.request();
 const recovered=JSON.parse(JSON.stringify(f.state.draft));
 assert.equal(recovered.dirty,true);
 assert.equal(recovered.uncertainWrite?.content,'baseX');
 assert.ok(recovered.uncertainWrite?.mutationId);
 const merged=mergedConflictDraft(recovered,{revision:2,content:'baseX'});
 assert.equal(merged?.content,'base');
 assert.equal(merged?.baseContent,'baseX');
 assert.equal(merged?.dirty,true);
 assert.equal(merged?.uncertainWrite,undefined);
 assert.equal(mergedConflictDraft(recovered,{revision:3,content:'other device'}),null);
});
test('an unchanged retry reuses the mutation ID, successful save clears it',async()=>{
 const f=fixture(), attempts:ScratchDraft[]=[];
 f.state.draft=editedScratchDraft(f.state.draft,'new');
 f.io.save=async draft=>{
  attempts.push(draft);
  if(attempts.length===1)throw Error('lost');
  return {content:draft.content,revision:2};
 };
 await f.sync.request();await f.sync.request();
 assert.ok(attempts[0].uncertainWrite?.mutationId);
 assert.equal(attempts[0].uncertainWrite?.mutationId,attempts[1].uncertainWrite?.mutationId);
 assert.equal(f.state.draft.uncertainWrite,undefined);
 assert.equal(f.state.draft.dirty,false);
});
