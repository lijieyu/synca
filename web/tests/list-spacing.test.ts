import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editorToMarkdown,markdownToEditor,type EditorNode} from '../src/markdown/editorDocument.ts';
const p=(text=''):EditorNode=>({type:'paragraph',...(text?{content:[{type:'text',text}]}:{})});
const list=(...text:string[]):EditorNode=>({type:'bulletList',content:text.map(t=>({type:'listItem',content:[p(t)]}))});
const shape=(n:EditorNode):unknown=>[n.type,n.text??'',(n.content??[]).map(shape)];
test('adjacent default bullet fragments do not introduce blank lines or mutate the document',()=>{
 const doc={type:'doc',content:[list('one'),list('two','three')]};const before=JSON.stringify(doc);
 assert.equal(editorToMarkdown(doc),'- one\n- two\n- three');assert.equal(JSON.stringify(doc),before);
});
test('intentional empty paragraphs survive repeated save/reload and clipboard round trips',()=>{
 for(const content of [[list('one'),p(),list('two')],[p(),p('text'),p(),p()], [p('a'),p(),p(),p('b')],[p(),p()]]){
  let doc:EditorNode={type:'doc',content};const expected=shape(doc);
  for(let i=0;i<3;i++){
   const saved=editorToMarkdown(doc);assert.equal(editorToMarkdown(doc,{clipboard:true}),saved);
   doc=markdownToEditor(saved);assert.deepEqual(shape(doc),expected,JSON.stringify(saved));
  }
 }
});
test('legacy mixed markers retain their spelling and deliberate gap without artificial boundaries',()=>{
 const saved=editorToMarkdown(markdownToEditor('### Title\n\n- one\n\n* two\n\n\n\n- three\n- four'));
 assert.equal(saved,'### Title\n\n- one\n* two\n\n\n\n- three\n- four');
 assert.equal(editorToMarkdown(markdownToEditor(saved)),saved);
});
test('normal loose lists and fenced code blank lines keep their semantics',()=>{
 assert.equal(markdownToEditor('- a\n\n- b').content?.length,1);
 const source='```text\n- a\n\n\n\n* b\n```';assert.equal(editorToMarkdown(markdownToEditor(source)),source);
});
test('nested list paragraphs and quotes retain deliberate gaps without flattening content',()=>{
 for(const content of [[{type:'blockquote',content:[p('a'),p(),p('b')]}],[{type:'bulletList',content:[{type:'listItem',content:[p('a'),p(),p('b')]}]}]]){
  const doc:EditorNode={type:'doc',content};assert.deepEqual(shape(markdownToEditor(editorToMarkdown(doc))),shape(doc));
 }
});
test('ordered list gap retains subsequent numbering and CRLF behaves like LF',()=>{
 const source='3. first\n\n\n\n4. next';
 const doc=markdownToEditor(source);assert.equal(doc.content?.[2].attrs?.start,4);
 assert.deepEqual(shape(markdownToEditor(source.replaceAll('\n','\r\n'))),shape(doc));
 assert.equal(editorToMarkdown(doc),source);
});
test('a pristine empty editor stays empty rather than persisting an artificial blank paragraph',()=>{
 assert.equal(editorToMarkdown(markdownToEditor('')),'');
});

test('all three pasted markers survive edits, save/reopen and copy without added blank lines',()=>{
 const source='- first\n* second\n+ third\n\n\n\n* fourth';
 let doc=markdownToEditor(source);
 for(let i=0;i<4;i++){
  assert.equal(editorToMarkdown(doc),source);
  assert.equal(editorToMarkdown(doc,{clipboard:true}),source);
  doc=markdownToEditor(editorToMarkdown(doc));
 }
 assert.deepEqual(doc.content?.filter(n=>n.type==='bulletList').map(n=>n.attrs?.bullet),['-','*','+','*']);
});
