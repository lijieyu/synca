import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {markdownToEditor,editorToMarkdown,type EditorNode} from '../src/markdown/editorDocument.ts';
import {parseMarkdown,type MarkdownNode} from '../src/markdown/parse.ts';
const flatten=(nodes:MarkdownNode[]):MarkdownNode[]=>nodes.flatMap(n=>[n,...flatten(n.children??[])]);
const editorNodes=(node:EditorNode):EditorNode[]=>[node,...(node.content??[]).flatMap(editorNodes)];
test('the editor preserves the shared Markdown corpus through an actual edit and serialization',()=>{
 const fixtures=JSON.parse(readFileSync(new URL('../../tests/fixtures/markdown-parity.json',import.meta.url),'utf8'));
 for(const fixture of fixtures){
  const doc=markdownToEditor(fixture.source);
  doc.content!.push({type:'paragraph',content:[{type:'text',text:'追加验收文字'}]});
  const after=editorToMarkdown(doc),nodes=flatten(parseMarkdown(after).children);
  const visible=nodes.map(n=>n.value??n.alt??'').join('\n');
  for(const content of fixture.contains)assert.ok(visible.includes(content),fixture.id+': '+content+'\n'+after);
  assert.equal(nodes.filter(n=>n.taskOffset!==undefined).length,fixture.taskCount,fixture.id);
  for(const type of fixture.types.filter((t:string)=>!['html','image'].includes(t)))assert.ok(nodes.some(n=>n.type===type),fixture.id+': '+type);
 }
});
test('image rows keep their grouping and images are never inline with text',()=>{
 const a='synca-image:00000000-0000-0000-0000-000000000001',b='synca-image:00000000-0000-0000-0000-000000000002';
 const doc=markdownToEditor(`before ![one](${a}) after\n\n![a](${a}) ![b](${b})\n\n![a](${a})`);
 const rows=editorNodes(doc).filter(n=>n.type==='imageRow');
 assert.deepEqual(rows.map(n=>n.content?.length),[1,2,1]);
 assert.ok(editorNodes(doc).filter(n=>n.type==='paragraph').every(n=>!n.content?.some(c=>c.type==='ownedImage')));
 assert.deepEqual(editorNodes(markdownToEditor(editorToMarkdown(doc))).filter(n=>n.type==='imageRow').map(n=>n.content?.length),[1,2,1]);
});
test('literal HTML and external images remain visible source and cannot become executable nodes',()=>{
 const source='<script>alert(1)</script>\n\n![external](https://evil.invalid/tracker.png)\n\n[bad](javascript:alert%281%29)';
 const doc=markdownToEditor(source),nodes=editorNodes(doc);
 assert.equal(nodes.filter(n=>n.type==='ownedImage').length,0);
 assert.ok(nodes.some(n=>n.type==='rawBlock'&&n.attrs?.source=== '<script>alert(1)</script>'));
 assert.ok(editorToMarkdown(doc).includes('tracker.png'));
 assert.ok(!nodes.some(n=>n.marks?.some(m=>m.type==='link')));
});
test('table alignment, ordered tasks, escaped punctuation and code language survive',()=>{
 const source='3. [x] done\n4. [ ] next\n\n|left|right|\n|:--|--:|\n|\\*literal\\*|`a`|\n\n```swift\nlet x = "# literal"\n```';
 const result=editorToMarkdown(markdownToEditor(source));
 const nodes=flatten(parseMarkdown(result).children);
 assert.deepEqual(nodes.find(n=>n.type==='table')?.align,['left','right']);
 assert.equal(nodes.find(n=>n.type==='list')?.start,3);
 assert.deepEqual(nodes.filter(n=>typeof n.checked==='boolean').map(n=>n.checked),[true,false]);
 assert.equal(nodes.find(n=>n.type==='code')?.lang,'swift');
 assert.ok(nodes.some(n=>n.value==='*literal*'));
});
test('unrelated edits retain link definitions, footnotes, unsafe links and code metadata',()=>{
 const original='A footnote[^n] and [reference][target].\n\n[^n]: footnote body\n\n[target]: https://example.org "target"\n\n[standalone]: https://example.net\n\n[bad](javascript:alert%281%29)\n\n```js title="demo"\nlet a = 1;\n```';
 let doc=markdownToEditor(original);doc.content!.push({type:'paragraph',content:[{type:'text',text:'unrelated edit'}]});
 let saved=editorToMarkdown(doc);
 for(const expected of ['[^n]','[^n]: footnote body','[reference][target]','[target]: https://example.org "target"','[standalone]: https://example.net','[bad](javascript:alert%281%29)','title="demo"'])assert.ok(saved.includes(expected),expected+'\n'+saved);
 assert.equal(editorToMarkdown(markdownToEditor(saved)),saved);
});
test('linked images and image headings retain their original semantics after editing elsewhere and reopening',()=>{
 const owned='synca-image:00000000-0000-0000-0000-000000000001';
 const original=`[![icon](https://example.org/icon.png)](https://example.org/a)\n\n[![owned](${owned})][site]\n\n### Figure ![inline](${owned})\n\n[site]: https://example.org/b\n\nElsewhere`;
 const doc=markdownToEditor(original);doc.content!.at(-1)!.content![0].text='Changed';
 const saved=editorToMarkdown(doc),opened=parseMarkdown(editorToMarkdown(markdownToEditor(saved)));
 const links=flatten(opened.children).filter(n=>n.type==='link');
 assert.deepEqual(links.map(n=>[n.url,n.children?.[0]?.type,n.children?.[0]?.url]),[['https://example.org/a','image','https://example.org/icon.png'],['https://example.org/b','image',owned]]);
 const heading=opened.children.find(n=>n.type==='heading');assert.equal(heading?.depth,3);assert.equal(heading?.children?.at(-1)?.url,owned);
});
