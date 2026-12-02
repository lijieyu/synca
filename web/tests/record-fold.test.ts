import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordFoldHeight} from '../src/utils/recordFold.ts';
test('moderate text and mixed records remain fully visible, including a three-line tail',()=>{
 for(const [kind,base] of [['text',450],['mixed',675]] as const){
  for(const height of [base-1,base,base+1,base+60])assert.equal(recordFoldHeight(kind,height,20),null);
  assert.equal(recordFoldHeight(kind,base+61,20),120);
 }
});
test('text and mixed records share six-line previews without protecting image rows',()=>{
 assert.equal(recordFoldHeight('text',900,24),144);
 assert.equal(recordFoldHeight('mixed',1500,24),144);
 assert.equal(recordFoldHeight('images',5000,24),null);
});
test('larger body text scales both the preview and the tail allowance',()=>{
 assert.equal(recordFoldHeight('text',550,40),null);
 assert.equal(recordFoldHeight('text',571,40),240);
});
