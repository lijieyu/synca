import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acceptedDraft,remoteDraft,localScratchCopies,persistScratchDraft,mergeScratchContent} from '../src/utils/scratchpad.ts';
test('an in-flight save never drops newer typing',()=>{
 const current={content:'new typing',revision:2,dirty:true};
 assert.deepEqual(acceptedDraft(current,'sent',{content:'sent',revision:3}),{content:'new typing',revision:3,dirty:true});
 assert.deepEqual(acceptedDraft(current,'new typing',{content:'new typing',revision:3}),{content:'new typing',revision:3,dirty:false});
});
test('polling keeps offline edits and accepts remote content only when clean',()=>{
 assert.deepEqual(remoteDraft({content:'offline',revision:1,dirty:true},{content:'remote',revision:2}),{content:'offline',revision:1,dirty:true});
 assert.deepEqual(remoteDraft({content:'old',revision:1,dirty:false},{content:'remote',revision:2}),{content:'remote',revision:2,dirty:false});
});
test('save acknowledgment advances the confirmed time and base without losing newer typing',()=>{
 const next=acceptedDraft({content:'new typing',revision:2,dirty:true,baseContent:'old'},'sent',{content:'sent',revision:3,updatedAt:'2026-11-29T12:03:00Z'});
 assert.equal(next.content,'new typing');assert.equal(next.dirty,true);assert.equal(next.updatedAt,'2026-11-29T12:03:00Z');assert.equal(next.baseContent,'sent');
});
test('concurrent non-overlapping edits merge; overlapping edits require a choice',()=>{
 assert.equal(mergeScratchContent('first\nlast','FIRST\nlast','first\nLAST'),'FIRST\nLAST');
 assert.equal(mergeScratchContent('abc','xabc','abc!'),'xabc!');
 assert.equal(mergeScratchContent('abc','aXc','aYc'),null);
 assert.equal(mergeScratchContent('abc','abc!','abc?'),null);
 assert.equal(mergeScratchContent('abc','abc!','abc!'),'abc!');
 assert.equal(mergeScratchContent(undefined,'mine','theirs'),null);
});

test('a clean poll in another tab cannot erase an offline draft or another writer',()=>{
 const map=new Map<string,string>();const storage={get length(){return map.size;},key:(i:number)=>[...map.keys()][i]??null,getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value);},removeItem:(key:string)=>{map.delete(key);}} as Storage;
 persistScratchDraft(storage,'account','tab-a',{content:'offline A',revision:1,dirty:true});
 persistScratchDraft(storage,'account','tab-b',{content:'cloud',revision:2,dirty:false});
 assert.equal(localScratchCopies(storage,'account')[0].content,'offline A');
 persistScratchDraft(storage,'account','tab-b',{content:'offline B',revision:2,dirty:true});
 persistScratchDraft(storage,'account','tab-a',{content:'offline A',revision:3,dirty:false});
 assert.deepEqual(localScratchCopies(storage,'account').map(copy=>copy.content),['offline B']);
 assert.deepEqual(localScratchCopies(storage,'different-account'),[]);
});
test('an adopted offline draft does not reappear after it was edited and successfully saved',()=>{
 const map=new Map<string,string>();const storage={get length(){return map.size;},key:(i:number)=>[...map.keys()][i]??null,getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value);},removeItem:(key:string)=>{map.delete(key);}} as Storage;
 persistScratchDraft(storage,'account','old-tab',{content:'old offline text',revision:1,dirty:true});
 const old=localScratchCopies(storage,'account')[0];
 const recovered={...old,content:'edited offline text',adoptedDrafts:{[old.id]:old.created_at}};
 persistScratchDraft(storage,'account','new-tab',recovered);
 persistScratchDraft(storage,'account','new-tab',acceptedDraft(recovered,'edited offline text',{content:'edited offline text',revision:2}));
 assert.deepEqual(localScratchCopies(storage,'account'),[]);
 const later={content:'different unsynced edits',revision:1,dirty:true,created_at:'2099-01-01T00:00:00Z'};
 storage.setItem('account:draft:old-tab',JSON.stringify(later));
 assert.equal(localScratchCopies(storage,'account')[0].content,'different unsynced edits');
});
test('a conflict arriving during composition waits for final input before advancing revision',async()=>{
 const {CompositionGate,mergedConflictDraft}=await import('../src/utils/scratchpad.ts');
 const gate=new CompositionGate<{content:string;revision:number}>();
 let local={content:'FIRST\nlast',baseContent:'first\nlast',revision:1,dirty:true};
 gate.start();assert.equal(gate.defer({content:'first\nLAST',revision:2}),true);
 assert.equal(local.revision,1);
 local={...local,content:'FIRST中文\nlast'};
 const pending=gate.finish();assert.ok(pending);const next=mergedConflictDraft(local,pending);assert.ok(next);
 assert.equal(next.content,'FIRST中文\nLAST');assert.equal(next.revision,2);
 assert.equal(gate.finish(),undefined);
});
test('oversize serialized content is retained locally and becomes saveable after shortening',async()=>{
 const {canSaveScratch}=await import('../src/utils/scratchpad.ts');
 assert.equal(canSaveScratch('a'.repeat(250000)),true);assert.equal(canSaveScratch('a'.repeat(250001)),false);
});
test('choosing cloud acknowledges only the recovered offline draft, never later edits',async()=>{
 const {chooseCloudDraft}=await import('../src/utils/scratchpad.ts');
 const map=new Map<string,string>();const storage={get length(){return map.size;},key:(i:number)=>[...map.keys()][i]??null,getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value);},removeItem:(key:string)=>{map.delete(key);}} as Storage;
 persistScratchDraft(storage,'account','old',{content:'offline',revision:1,dirty:true});
 const old=localScratchCopies(storage,'account')[0];
 const current={...old,adoptedDrafts:{[old.id]:old.created_at}};
 persistScratchDraft(storage,'account','new',chooseCloudDraft(current,{content:'cloud',revision:3}));
 assert.deepEqual(localScratchCopies(storage,'account'),[]);
 storage.setItem(old.id,JSON.stringify({...old,content:'later',created_at:'2099-01-01T00:00:00Z'}));
 assert.equal(localScratchCopies(storage,'account')[0].content,'later');
});
test('merges independent paragraph hunks in both directions and keeps competing hunks unresolved',()=>{
 const base='First\n\nMiddle\n\nLast',outer='First!\n\nMiddle\n\nLast!',inner='First\n\nMiddle!\n\nLast';
 for(const [a,b] of [[outer,inner],[inner,outer]])assert.equal(mergeScratchContent(base,a,b),'First!\n\nMiddle!\n\nLast!');
 assert.equal(mergeScratchContent(base,outer,inner+'?'),null);
 assert.equal(mergeScratchContent(base,outer,'First!\n\nMiddle?\n\nLast'),'First!\n\nMiddle?\n\nLast!');
 assert.equal(mergeScratchContent(base,'First\n\nNew A\n\nMiddle\n\nLast','First\n\nNew B\n\nMiddle\n\nLast'),null);
});
