import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitComposedRecord} from '../src/markdown/composedRecord.ts';
import {parseMarkdown} from '../src/markdown/parse.ts';
const id='00000000-0000-0000-0000-000000000001';
const row=`![](synca-image:${id})`;
test('trusted composed image rows survive unfinished caption fences and comments',()=>{
 for(const caption of ['```js\n# comment','<!-- literal caption','    indented caption']){
  const parts=splitComposedRecord(caption+'\n\n'+row,[id]);assert.deepEqual(parts,{caption,images:row});
  assert.equal(parseMarkdown(parts.images).children[0].children[0].type,'image');
 }
});
test('legacy code examples and foreign or edited noncanonical rows remain ordinary source',()=>{
 const source='```markdown\n\n'+row;
 assert.equal(splitComposedRecord(source,undefined),null);
 assert.equal(splitComposedRecord(source,['00000000-0000-0000-0000-000000000002']),null);
 assert.equal(splitComposedRecord(source+' other text',[id]),null);
 assert.deepEqual(splitComposedRecord(row,[id]),{caption:'',images:row});
});
test('rebuilds caption-only changes without changing the trusted image row or ordinary text',async()=>{
 const {editedRecordBody}=await import('../src/markdown/composedRecord.ts');
 const id2='00000000-0000-0000-0000-000000000002',images=row.replace(id,id2)+' '+row;
 const original='Caption\n\n'+images,parts=splitComposedRecord(original,[id2,id]);
 for(const caption of ['Caption!','All replaced','', '   '])assert.equal(editedRecordBody(caption,parts),caption.trim()?caption+'\n\n'+images:images);
 assert.equal(editedRecordBody('ordinary',null),'ordinary');
});
