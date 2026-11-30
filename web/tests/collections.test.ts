import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordsInArea, taskCounts, libraryCounts } from '../src/utils/collections.ts';
import { shouldFollowRecordBottom } from '../src/utils/recordScroll.ts';
const records=[
 {id:'task',categoryId:'work',isCleared:false},
 {id:'done',categoryId:'work',isCleared:true},
 {id:'saved',categoryId:'work',isCleared:false,collectedAt:'2026-11-25T00:00:00Z'},
 {id:'account',categoryId:'account',isCleared:false,collectedAt:'2026-11-26T00:00:00Z'},
];
test('collection contents never enter task lists or counts',()=>{
 assert.deepEqual(recordsInArea(records,false).map(x=>x.id),['task','done']);
 assert.deepEqual(taskCounts(records),{total:1,categories:{work:1}});
});
test('collection entries arrive at the end in chronological collected order',()=>{
 const movedLater = {id:'older-record',categoryId:'work',isCleared:true,collectedAt:'2026-11-27T00:00:00Z'};
 assert.deepEqual(recordsInArea([movedLater,...records],true).map(x=>x.id),['saved','account','older-record']);
 assert.deepEqual(recordsInArea(records,true,'work').map(x=>x.id),['saved']);
});

test('record bottom follows scope changes and local sends', () => {
  assert.equal(shouldFollowRecordBottom('scope', false, false), true);
  assert.equal(shouldFollowRecordBottom('send', false, false), true);
});

test('record layout changes preserve the reader position unless already at the bottom', () => {
  assert.equal(shouldFollowRecordBottom('layout', false, false), false);
  assert.equal(shouldFollowRecordBottom('layout', true, false), true);
});

test('search reveal takes precedence over the record bottom anchor', () => {
  assert.equal(shouldFollowRecordBottom('scope', true, true), false);
  assert.equal(shouldFollowRecordBottom('send', false, true), false);
  assert.equal(shouldFollowRecordBottom('layout', true, true), false);
});


test('library counts use saved records, independent of completion and visible category', () => {
 const savedDone={id:'saved-done',categoryId:'work',isCleared:true,collectedAt:'now'};
 const deleted={...savedDone,id:'deleted',isDeleted:true};
 const composition={...savedDone,id:'composition',categoryId:'account',composedImageIds:['a','b','c']};
 const all=[...records,savedDone,deleted,composition];
 assert.deepEqual(libraryCounts(all),{total:4,categories:{work:2,account:2}});
 assert.deepEqual(libraryCounts([]),{total:0,categories:{}});
 const moved=all.map(r=>r.id==='saved'?{...r,categoryId:'account'}:r).filter(r=>r.id!=='saved-done');
 assert.deepEqual(libraryCounts(moved),{total:3,categories:{account:3}});
 assert.deepEqual(taskCounts(all),{total:1,categories:{work:1}});
});
