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
