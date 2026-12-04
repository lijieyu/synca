import {test} from 'node:test';
import assert from 'node:assert/strict';
import {markdownToEditor,editorToMarkdown,type EditorNode} from '../src/markdown/editorDocument.ts';
import {parseMarkdown,toggleMarkdownTask} from '../src/markdown/parse.ts';
const items=(node:EditorNode):EditorNode[]=>[...(node.type==='listItem'?[node]:[]),...(node.content??[]).flatMap(items)];
test('independent indentation survives save/reload without adding empty parents or changing siblings',()=>{
 for(const source of ['- first\n- second','1. first\n2. second','- [ ] first\n- [x] second','- **first**\n  - nested\n- second','- ']){
  const doc=markdownToEditor(source),before=items(doc);before[0].attrs!.indent=2;
  const stored=editorToMarkdown(doc),restored=items(markdownToEditor(stored));
  assert.equal(restored.length,before.length);
  assert.equal(restored[0].attrs!.indent,2);
  assert.ok(restored.slice(1).every(n=>n.attrs!.indent===0));
  assert.equal(editorToMarkdown(markdownToEditor(stored)),stored);
  assert.ok(!editorToMarkdown(doc,{clipboard:true}).includes('synca-list-indent'));
 }
});
test('indent spacing never hides HTML, code, or changes checkbox source offsets',()=>{
 const source='- [ ] \u2003first\n- second';
 const item=parseMarkdown(source).children[0].children![0];
 assert.equal(item.indent,1);assert.equal(item.children![0].children![0].value,'first');
 assert.equal(toggleMarkdownTask(source,item.taskOffset!),source.replace('[ ]','[x]'));
 assert.equal(parseMarkdown('```\n<!--synca-list-indent:1-->\n```').children[0].value,'<!--synca-list-indent:1-->');
 assert.equal(parseMarkdown('- first <!--synca-list-indent:99-->').children[0].children![0].indent,undefined);
});

import {Schema} from '@tiptap/pm/model';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import * as commands from '../src/markdown/listIndent.ts';
const schema=new Schema({nodes:{doc:{content:'block+'},paragraph:{group:'block',content:'text*'},codeBlock:{group:'block',content:'text*',code:true},text:{group:'inline'}}});
test('Tab indents an empty paragraph without moving focus; Shift Tab reverses it',()=>{
 let state=EditorState.create({schema,doc:schema.node('doc',null,[schema.node('paragraph')])});
 const apply=(tr:any)=>{state=state.apply(tr);};
 assert.equal(commands.adjustTextIndent(1)(state,apply),true);assert.equal(state.doc.textContent,'    ');assert.equal(state.selection.from,5);
 assert.equal(commands.adjustTextIndent(-1)(state,apply),true);assert.equal(state.doc.textContent,'');
 assert.equal(commands.adjustTextIndent(-1)(state,apply),true);
});
test('selected paragraphs and code lines indent together and outdent without deleting text',()=>{
 for(const type of ['paragraph','codeBlock']){
  let state=EditorState.create({schema,doc:schema.node('doc',null,[schema.node(type,null,schema.text('one\ntwo'))])});
  state=state.apply(state.tr.setSelection(TextSelection.create(state.doc,1,8)));
  const apply=(tr:any)=>{state=state.apply(tr);};
  commands.adjustTextIndent(1)(state,apply);assert.equal(state.doc.textContent,'    one\n    two');
  commands.adjustTextIndent(-1)(state,apply);assert.equal(state.doc.textContent,'one\ntwo');
 }
});
test('plain indentation round trips through Markdown, including an otherwise empty line',()=>{
 for(const text of ['    ','    hello','before    after']){
  const doc:EditorNode={type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]};
  const restored=markdownToEditor(editorToMarkdown(doc));assert.equal(restored.content![0].type,'paragraph');assert.equal(restored.content![0].content![0].text,text);
 }
});
test('selection ending at next paragraph start never indents the unselected paragraph',()=>{
 let state=EditorState.create({schema,doc:schema.node('doc',null,['one','two'].map(t=>schema.node('paragraph',null,schema.text(t))))});
 state=state.apply(state.tr.setSelection(TextSelection.create(state.doc,1,6)));
 commands.adjustTextIndent(1)(state,tr=>{state=state.apply(tr);});
 assert.equal(state.doc.child(0).textContent,'    one');assert.equal(state.doc.child(1).textContent,'two');
});
import {history,undo} from '@tiptap/pm/history';
test('mixed paragraph and list indentation changes both in a single undo step',()=>{
 const mixed=new Schema({nodes:{...schema.spec.nodes.toObject(),bulletList:{group:'block',content:'listItem+'},listItem:{content:'paragraph block*',attrs:{indent:{default:0}}}}});
 const doc=mixed.node('doc',null,[mixed.node('paragraph',null,mixed.text('plain')),mixed.node('bulletList',null,[mixed.node('listItem',null,[mixed.node('paragraph',null,mixed.text('listed'))])])]);
 let state=EditorState.create({schema:mixed,doc,plugins:[history()]});
 state=state.apply(state.tr.setSelection(TextSelection.create(state.doc,1,doc.content.size-3)));
 const apply=(tr:any)=>{state=state.apply(tr);};
 commands.adjustEditorIndent(1)(state,apply);
 assert.equal(state.doc.firstChild!.textContent,'    plain');assert.equal(state.doc.child(1).firstChild!.attrs.indent,1);
 assert.equal(undo(state,apply),true);assert.ok(state.doc.eq(doc));
});
