import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getSchema} from '@tiptap/core';
import {EditorState} from '@tiptap/pm/state';
import {history,undo} from '@tiptap/pm/history';
import {editorExtensions} from '../src/markdown/editorExtensions.ts';
import {markdownToEditor} from '../src/markdown/editorDocument.ts';
import {classifyRecordCopy,assertImageCopySession} from '../src/utils/imageCopyPolicy.ts';
import {deleteOwnedImage} from '../src/utils/editorImageActions.ts';
const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002';
test('record copy classifies text, a single image, multi image, and mixed captions',()=>{
 assert.deepEqual(classifyRecordCopy('**Hello**'),{kind:'text',text:'**Hello**'});
 assert.deepEqual(classifyRecordCopy(`![one](synca-image:${a})`),{kind:'image',id:a});
 assert.deepEqual(classifyRecordCopy(`![one](synca-image:${a}) ![two](synca-image:${b})`),{kind:'multiple-images'});
 assert.deepEqual(classifyRecordCopy(`Caption\n\n![one](synca-image:${a}) ![two](synca-image:${b})`),{kind:'text',text:'Caption'});
});
test('reference and linked image captions never leak internal references or count image alt as caption',()=>{
 assert.deepEqual(classifyRecordCopy(`[![one][img]](https://example.com)\n\n[img]: synca-image:${a}`),{kind:'image',id:a});
 const mixed=classifyRecordCopy(`Caption ![one][img]\n\n[img]: synca-image:${a}`);
 assert.deepEqual(mixed,{kind:'text',text:'Caption'});
 const literal=classifyRecordCopy(`do not expose synca-image:${a}`);assert.equal(literal.kind,'text');assert.ok(!JSON.stringify(literal).includes('synca-image:'));
});
test('copy rejects absent/changed sessions and expired assets before bytes are released',()=>{
 assert.doesNotThrow(()=>assertImageCopySession('one','one','2030-01-01',0));
 assert.throws(()=>assertImageCopySession('one','two'),{name:'AbortError'});
 assert.throws(()=>assertImageCopySession(null,null),{name:'AbortError'});
 assert.throws(()=>assertImageCopySession('one','one','2000-01-01'),/expired/);
});
test('single image deletion preserves neighbors, removes an empty row, and is exactly undoable',()=>{
 const schema=getSchema(editorExtensions());
 for(const source of [`before\n\n![one](synca-image:${a}) ![two](synca-image:${b})\n\nafter`,`before\n\n![one](synca-image:${a})\n\nafter`,`| image | value |\n| - | - |\n| ![one](synca-image:${a}) | stay |`]){
  let state=EditorState.create({schema,doc:schema.nodeFromJSON(markdownToEditor(source)),plugins:[history()]});const before=state.doc;
  let at=-1;state.doc.descendants((node,pos)=>{if(at<0&&node.type.name==='ownedImage')at=pos;});
  const tr=deleteOwnedImage(state.tr,at);assert.ok(tr);state=state.apply(tr);state.doc.check();
  assert.ok(!JSON.stringify(state.doc.toJSON()).includes(a));
  assert.equal(undo(state,tr=>{state=state.apply(tr);}),true);assert.ok(state.doc.eq(before));
 }
});
test('context copy targets the clicked image, never the first sibling, and rejects expired hits',async()=>{
 const {imageContextAttachment}=await import('../src/utils/imagePreview.ts');
 const second={dataset:{previewUrl:'/second',previewName:'second',previewExpires:'2030-01-01'}};
 const target={closest:(selector:string)=>selector==='[data-preview-url]'?second:null};
 assert.equal(imageContextAttachment(target as unknown as Element)?.url,'/second');
 second.dataset.previewExpires='2000-01-01';assert.equal(imageContextAttachment(target as unknown as Element),undefined);
 assert.equal(imageContextAttachment({closest:()=>null} as unknown as Element),undefined);
});
test('server-declared image suffix stays separate from an unfinished caption code fence',()=>{
 assert.deepEqual(classifyRecordCopy(`\`\`\`javascript\nconst caption = 1\n\n![](synca-image:${a})`,[a]),{kind:'text',text:'```javascript\nconst caption = 1'});
});
