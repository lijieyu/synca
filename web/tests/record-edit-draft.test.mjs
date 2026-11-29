import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordEditAction,recordEditPayload,moveRecordImage} from '../src/utils/recordEditDraft.ts';
test('empty save asks for confirmation; cancellation leaves draft data untouched',()=>{
 const items=[{key:'a',id:'asset'}];assert.equal(recordEditAction('',items),'save');assert.equal(recordEditAction('   ',[]),'confirm-delete');assert.equal(recordEditAction('caption',[]),'save');assert.deepEqual(items,[{key:'a',id:'asset'}]);
});
test('orders existing and new images without uploading until submission',()=>{
 const file={name:'local.png'};const items=[{key:'a',id:'existing'},{key:'b',file},{key:'c',id:'last'}];
 const reordered=moveRecordImage(items,1,0);assert.deepEqual(recordEditPayload(reordered),{imageOrder:['new:0','existing','last'],images:[file]});assert.equal(items[0].id,'existing');
});
