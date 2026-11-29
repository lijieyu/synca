import {test} from 'node:test';import assert from 'node:assert/strict';
import {getSchema} from '@tiptap/core';
import {editorExtensions} from '../src/markdown/editorExtensions.ts';
import {findTextRanges,findEditorMatches} from '../src/markdown/editorSearch.ts';
const schema=getSchema(editorExtensions());
test('all occurrences use actual UTF16 ranges without treating query as regex',()=>{
 assert.deepEqual(findTextRanges('便笺 A+B 便笺 a+b','a+b'),[{from:3,to:6},{from:10,to:13}]);
 assert.equal(findTextRanges('甲甲甲','甲').length,3);assert.equal(findTextRanges('abc','').length,0);
});
test('matches cross formatting boundaries but not paragraph boundaries',()=>{
 const doc=schema.nodeFromJSON({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'查'},{type:'text',text:'找',marks:[{type:'bold'}]},{type:'text',text:'，查找'}]},{type:'paragraph',content:[{type:'text',text:'查找'}]}]});
 const matches=findEditorMatches(doc,'查找');assert.equal(matches.length,3);
 assert.deepEqual(matches.map(r=>doc.textBetween(r.from,r.to)),['查找','查找','查找']);
 assert.equal(findEditorMatches(doc,'找查').length,0);
});

test('search navigation never edits content or creates undo entries; edits refresh counts',async()=>{
 const {EditorState}=await import('@tiptap/pm/state');
 const {history,undoDepth}=await import('@tiptap/pm/history');
 const {NoteSearch,noteSearchKey}=await import('../src/markdown/editorSearch.ts');
 const plugins=NoteSearch.config.addProseMirrorPlugins!.call({} as never);
 let state=EditorState.create({schema,doc:schema.nodeFromJSON({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'便笺 便笺'}]}]}),plugins:[...plugins,history()]});
 const original=state.doc.toJSON(),selection=state.selection.toJSON();
 const search=state.tr.setMeta(noteSearchKey,{query:'便笺'});assert.equal(search.docChanged,false);state=state.apply(search);
 assert.equal(noteSearchKey.getState(state)?.matches.length,2);
 state=state.apply(state.tr.setMeta(noteSearchKey,{index:-1}));assert.equal(noteSearchKey.getState(state)?.index,1);
 assert.deepEqual(state.doc.toJSON(),original);assert.deepEqual(state.selection.toJSON(),selection);assert.equal(undoDepth(state),0);
 state=state.apply(state.tr.insertText('便笺 ',1));assert.equal(noteSearchKey.getState(state)?.matches.length,3);
 state=state.apply(state.tr.setMeta(noteSearchKey,{query:''}));assert.equal(noteSearchKey.getState(state)?.matches.length,0);assert.equal(undoDepth(state),1);
});

test('adjacent repeats and pinyin preserve every occurrence',()=>{
 assert.equal(findTextRanges('查找查找 查找','查找').length,3);
 assert.equal(findTextRanges('便笺便笺 便笺','bianjian').length,3);
 assert.equal(findTextRanges('café cafe','cafe').length,2);
});
test('visible raw blocks and image captions can be found without changing their atoms',async()=>{
 const {markdownToEditor}=await import('../src/markdown/editorDocument.ts');
 const doc=schema.nodeFromJSON(markdownToEditor('<div>hello hello</div>'));
 assert.equal(findEditorMatches(doc,'hello').length,2);
 assert.ok(findEditorMatches(doc,'hello').every(range=>range.node));
});
test('table-ended notes do not append paragraphs on search or focus transactions',async()=>{
 const {getExtensionField}=await import('@tiptap/core');
 const {EditorState}=await import('@tiptap/pm/state');
 const {EditableTrailingNode}=await import('../src/markdown/editorExtensions.ts');
 const {markdownToEditor}=await import('../src/markdown/editorDocument.ts');
 const pluginFactory=getExtensionField(EditableTrailingNode,'addProseMirrorPlugins',{name:EditableTrailingNode.name,options:EditableTrailingNode.options,storage:EditableTrailingNode.storage,editor:{schema} as never,type:null});
 const plugins=pluginFactory!();
 let state=EditorState.create({schema,doc:schema.nodeFromJSON(markdownToEditor('| a |\n|---|\n| b |')),plugins});
 const original=state.doc.toJSON();
 state=state.applyTransaction(state.tr.setMeta('focus',true)).state;
 assert.deepEqual(state.doc.toJSON(),original);
 state=state.applyTransaction(state.tr.insertText('c',3)).state;
 assert.equal(state.doc.lastChild?.type.name,'paragraph');
});
