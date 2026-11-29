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
