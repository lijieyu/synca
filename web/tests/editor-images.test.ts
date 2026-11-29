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
test('table cells reject unrepresentable blocks and retain pasted code as literal cell text',()=>{
 const doc=schema.nodeFromJSON(markdownToEditor('| a |\n| - |\n| b |'));doc.check();
 const cell=schema.nodes.tableCell;
 for(const type of ['horizontalRule','blockquote','codeBlock','table']){
  const invalid=cell.create(null,schema.nodes[type].createAndFill());assert.throws(()=>invalid.check(),type);
 }
 const text='# comment\n\n  indented\n> quoted\n---';
 const table=doc.toJSON();table.content[0].content[1].content[0].content=[{type:'paragraph',content:[{type:'text',text}]}];
 const saved=editorToMarkdown(table),reopened=schema.nodeFromJSON(markdownToEditor(saved));
 assert.equal(reopened.child(0).child(1).child(0).textContent,text);
});
test('source fallback nodes and code metadata survive the actual editor schema',()=>{
 const source='A footnote[^n]\n\n[^n]: full note\n\n[unused]: https://example.org\n\n```js title="keep"\n# literal\n```';
 const doc=schema.nodeFromJSON(markdownToEditor(source));doc.check();
 const saved=editorToMarkdown(doc.toJSON());
 for(const expected of ['[^n]','[^n]: full note','[unused]: https://example.org','title="keep"'])assert.ok(saved.includes(expected),expected);
});
test('images can move before the first text block and undo restores the exact document',()=>{
 let state=EditorState.create({schema,doc:schema.nodeFromJSON(markdownToEditor(`first\n\n![a](${a})`)),plugins:[history()]});
 const before=state.doc;let from=0;state.doc.descendants((n,p)=>{if(n.type.name==='ownedImage')from=p;});
 const tr=moveImage(state.tr,from,0,'before',0);assert.ok(tr);state=state.apply(tr);
 assert.equal(state.doc.firstChild?.type.name,'imageRow');assert.equal(state.doc.lastChild?.textContent,'first');
 assert.equal(undo(state,tr=>{state=state.apply(tr);}),true);assert.ok(state.doc.eq(before));
});
test('mixed text/image table cells keep column count and neighboring values over repeated edits',()=>{
 const source=`| first | second |\n| --- | --- |\n| x ![a\\|b](${a}) y | two |`;
 let saved=source;
 for(let i=0;i<3;i++){
  const doc=schema.nodeFromJSON(markdownToEditor(saved));doc.check();
  assert.equal(doc.firstChild?.child(1).childCount,2);
  assert.equal(doc.firstChild?.child(1).child(1).textContent,'two');
  saved=editorToMarkdown(doc.toJSON());
  assert.ok(saved.includes('x '));assert.ok(saved.includes(' y'));assert.ok(saved.includes(a));
 }
});
test('reference links/images remain interactive schema content with reference form and marks',()=>{
 const source=`**before [link][id] after**\n\n![photo][asset]\n\n[id]: https://example.org\n\n[asset]: ${a}`;
 let saved=source;
 for(let i=0;i<2;i++){
  const doc=schema.nodeFromJSON(markdownToEditor(saved));doc.check();let image=false,link=false;
  doc.descendants(n=>{if(n.type.name==='ownedImage')image=n.attrs.src===a;if(n.text==='link')link=n.marks.some(m=>m.type.name==='link')&&n.marks.some(m=>m.type.name==='bold');});
  assert.equal(image,true);assert.equal(link,true);
  saved=editorToMarkdown(doc.toJSON());assert.ok(saved.includes('][id]'));assert.ok(saved.includes('![photo][asset]'));
 }
});

test('nested image links and marks in mixed cells stay valid and lossless',()=>{
 for(const image of [`[![one](${a})](https://example.org)`,`**![one](${a})**`,`*[![one](${a})](https://example.org)*`]){
  let source=`| first | second |\n| --- | --- |\n| before ${image} after | two |`;
  for(let i=0;i<3;i++){
   const doc=schema.nodeFromJSON(markdownToEditor(source));assert.doesNotThrow(()=>doc.check());
   assert.equal(doc.firstChild?.child(1).childCount,2);assert.equal(doc.firstChild?.child(1).child(1).textContent,'two');
   source=editorToMarkdown(doc.toJSON());assert.ok(source.includes(image));assert.ok(source.includes('before '));assert.ok(source.includes(' after'));
  }
 }
});

test('edge drops around a table image do not create columns or split the table',()=>{
 const doc=schema.nodeFromJSON(markdownToEditor(`![b](${b})\n\n| a | b |\n| - | - |\n| ![a](${a}) | two |`));
 const rows:number[]=[];doc.descendants((n,p)=>{if(n.type.name==='imageRow')rows.push(p);});
 for(const mode of ['before','after'] as const){
  const tr=moveImage(EditorState.create({doc}).tr,rows[0]+1,rows[1],mode,0);assert.ok(tr);tr.doc.check();
  const reopened=schema.nodeFromJSON(markdownToEditor(editorToMarkdown(tr.doc.toJSON())));reopened.check();
  const tables=[];reopened.descendants(n=>{if(n.type.name==='table')tables.push(n);});
  assert.equal(tables.length,1);assert.equal(tables[0].childCount,2);assert.equal(tables[0].child(1).childCount,2);assert.equal(tables[0].child(1).child(1).textContent,'two');
  assert.equal(reopened.child(mode==='before'?0:1).type.name,'imageRow');
 }
});
