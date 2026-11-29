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

for (const prefix of ['', 'collection:']) {
  for (const outcome of ['confirmed', 'cancelled']) {
    test(`holds recovery into the ${prefix || 'task'} fallback until its send is ${outcome}`, () => {
      const captions = createComposerDrafts(), images = createImageDrafts();
      const fallback = prefix + 'inbox', deleted = prefix + 'gone';
      const other = prefix ? '' : 'collection:';
      const valid = ['inbox', 'collection:inbox'];
      const original = new File(['original'], 'original.png'), unsent = new File(['unsent'], 'unsent.png');
      captions.set(fallback,'original',8,8); images.add(fallback,[original]);
      captions.set(deleted,'unsent',6,6); images.add(deleted,[unsent]);
      captions.set(other+'gone','other area',10,10); images.add(other+'gone',[unsent]);
      const submission = images.attempt(fallback,'original','inbox',Boolean(prefix));
      const recover = pending => {
        captions.recoverScopes(valid,'inbox',deleted,pending);
        images.recover(valid,'inbox',pending);
      };

      recover([fallback]);
      assert.equal(captions.get(fallback).text,submission.text);
      assert.equal(images.files(fallback),submission.files);
      assert.equal(images.attempt(fallback,'original','inbox',Boolean(prefix)),submission);
      assert.equal(captions.get(deleted).text,'unsent');
      assert.deepEqual(images.files(deleted),[unsent]);
      assert.equal(captions.get(other+'inbox').text,'other area');
      assert.deepEqual(images.files(other+'inbox'),[unsent]);

      if (outcome === 'confirmed') {
        captions.set(fallback,'',0,0); images.clear(fallback);
      } else {
        images.forgetAttempt(submission);
      }
      recover([]);
      assert.equal(captions.get(fallback).text,outcome === 'confirmed' ? 'unsent' : 'unsent\n\noriginal');
      assert.deepEqual(images.files(fallback),outcome === 'confirmed' ? [unsent] : [unsent,original]);
      assert.equal(captions.get(deleted).text,'');
      assert.equal(images.files(deleted).length,0);
    });
  }
}
