import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getSchema} from '@tiptap/core';
import {EditorState} from '@tiptap/pm/state';
import {readFileSync} from 'node:fs';
import {history,undo} from '@tiptap/pm/history';
import {editorExtensions,moveImage} from '../src/markdown/editorExtensions.ts';
import {markdownToEditor,editorToMarkdown} from '../src/markdown/editorDocument.ts';
const a='synca-image:00000000-0000-0000-0000-000000000001',b='synca-image:00000000-0000-0000-0000-000000000002';
const schema=getSchema(editorExtensions());
test('remote replacement cannot be undone into a stale page or initial empty document',()=>{
 let state=EditorState.create({schema,doc:schema.nodeFromJSON(markdownToEditor('')),plugins:[history()]});
 const replace=(text:string)=>{const doc=schema.nodeFromJSON(markdownToEditor(text));state=state.apply(state.tr.replaceWith(0,state.doc.content.size,doc.content).setMeta('addToHistory',false));};
 replace('remote page');assert.equal(undo(state),false);
 state=state.apply(state.tr.insertText(' typed',state.doc.content.size-1));
 replace('new page from another device');
 undo(state,tr=>{state=state.apply(tr);});
 assert.equal(state.doc.textContent,'new page from another device');
});
test('every shared fixture produces a valid editable schema document',()=>{
 const fixtures=JSON.parse(readFileSync(new URL('../../tests/fixtures/markdown-parity.json',import.meta.url),'utf8'));
 for(const fixture of fixtures)assert.doesNotThrow(()=>schema.nodeFromJSON(markdownToEditor(fixture.source)).check(),fixture.id);
});
test('a row move uses one undoable document transaction and preserves surrounding text',()=>{
 const doc=schema.nodeFromJSON(markdownToEditor(`first\n\n![a](${a})\n\nmiddle\n\n![b](${b})\n\nlast`));
 const positions:{pos:number;size:number}[]=[];doc.descendants((node,pos)=>{if(node.type.name==='imageRow')positions.push({pos,size:node.nodeSize});});
 const state=EditorState.create({doc});
 const tr=moveImage(state.tr,positions[1].pos+1,positions[0].pos,'inside',1);
 assert.ok(tr);
 const result=editorToMarkdown(tr.doc.toJSON());
 assert.ok(result.includes(`![a](${a}) ![b](${b})`));
 assert.ok(result.includes('middle'));assert.ok(result.endsWith('last'));
});
test('move image out of a row and reject invalid or same-position moves',()=>{
 const doc=schema.nodeFromJSON(markdownToEditor(`![a](${a}) ![b](${b})`));
 const state=EditorState.create({doc});
 const tr=moveImage(state.tr,2,0,'after',0);assert.ok(tr);
 assert.equal(tr.doc.childCount,2);
 assert.equal(tr.doc.child(0).childCount,1);assert.equal(tr.doc.child(1).childCount,1);
 assert.equal(moveImage(state.tr,50,0,'inside',0),null);
 assert.equal(moveImage(state.tr,1,0,'inside',0),null);
});
