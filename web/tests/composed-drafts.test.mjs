import test from 'node:test';
import assert from 'node:assert/strict';
import {createImageDrafts} from '../src/utils/imageDrafts.ts';

test('staging is ordered and scoped, retry identity follows the exact draft', () => {
  const drafts = createImageDrafts();
  const a = new File(['a'],'a.png',{type:'image/png'}), b = new File(['b'],'b.png',{type:'image/png'});
  drafts.add('work',[a,b]);
  assert.deepEqual(drafts.files('work'),[a,b]);
  assert.deepEqual(drafts.files('library'),[]);
  const first=drafts.attempt('work','caption');
  assert.equal(drafts.attempt('work','caption'),first);
  assert.notEqual(drafts.attempt('work','edited'),first);
  drafts.remove('work',0);
  assert.deepEqual(drafts.files('work'),[b]);
  drafts.add('library',[a]);
  drafts.recover(['inbox','library'],'inbox');
  assert.deepEqual(drafts.files('inbox'),[b]); assert.deepEqual(drafts.files('library'),[a]);
  assert.deepEqual(drafts.files('work'),[]);
});

import {createComposerDrafts} from '../src/utils/composerDrafts.ts';
test('deleted record and library drafts recover into their own fallback',()=>{
  const drafts=createComposerDrafts();
  drafts.set('gone','task',4,4); drafts.set('collection:gone','library',7,7);
  drafts.recoverScopes(['inbox','collection:inbox'],'inbox','collection:gone');
  assert.equal(drafts.get('collection:inbox').text,'library'); assert.equal(drafts.get('inbox').text,'task');
});

test('retrying an unchanged overview draft keeps the first destination and key after a default change',()=>{
  const drafts=createImageDrafts(), picture=new File(['png'],'one.png',{type:'image/png'});
  drafts.add('__all__',[picture]);
  const original=drafts.attempt('__all__','caption','category-A',false);
  const retry=drafts.attempt('__all__','caption','category-B',false);
  assert.equal(retry,original);
  assert.equal(retry.categoryId,'category-A');assert.deepEqual(retry.files,[picture]);
  assert.equal(retry.scope,'__all__');assert.equal(retry.isCollected,false);assert.ok(retry.id);
  drafts.forgetAttempt(original);
  const replacement=drafts.attempt('__all__','caption','category-B',false);
  assert.notEqual(replacement.id,original.id);assert.equal(replacement.categoryId,'category-B');
});
