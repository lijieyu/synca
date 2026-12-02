import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {countTextStatistics,editorStatisticsText} from '../src/utils/textStatistics.ts';
import {markdownToEditor,type EditorNode} from '../src/markdown/editorDocument.ts';
const observed=JSON.parse(readFileSync(new URL('../../tests/fixtures/text-statistics/joyspace-observed.json',import.meta.url),'utf8'));

test('confirmed Joyspace character observations match code-point counts; unverified soft break is not evidence',()=>{
 for(const row of observed.samples){
  if(row.kind==='Shift+Enter')continue;
  const counts=countTextStatistics(row.sample);
  assert.equal(counts.charactersWithoutSpaces,row.counts[1],JSON.stringify(row.sample));
  assert.equal(counts.charactersWithSpaces,row.counts[2],JSON.stringify(row.sample));
 }
});
test('Synca word policy is explicit, not a fit to the unknown Joyspace algorithm',()=>{
 const cases:[string,number][]=[['你好世界',4],['hello world',2],['你好Synca世界',5],['你好 Synca 2026!',4],['2026',1],['3.14',1],['1,000',1],['Synca2026',1],['你好，世界！',4],['，。！？',0],['.,!?',0],['hello-world',2],["don't",1],['é',1],['e\u0301',1],['😀',1],['👍🏽',1],['👨‍👩‍👧‍👦',1],['🇨🇳',1],['1️⃣',1],['',0]];
 for(const [text,words] of cases)assert.equal(countTextStatistics(text).words,words,text);
});
test('Synca-defined whitespace and Unicode cases beyond Joyspace evidence',()=>{
 assert.deepEqual(countTextStatistics('a\t\r\nb\u2028c'),{words:3,charactersWithoutSpaces:3,charactersWithSpaces:3});
 assert.equal(countTextStatistics('a\u00a0b').charactersWithSpaces,3);
 assert.equal(countTextStatistics('a\u00a0b').charactersWithoutSpaces,2);
 assert.equal(countTextStatistics('a\u200bb').charactersWithoutSpaces,3); // Zero-width space is a code point, not Unicode White_Space.
 assert.equal(countTextStatistics('𠀀').charactersWithSpaces,1);
 assert.equal(countTextStatistics('e\u0301').charactersWithSpaces,2); // No Unicode normalization.
});
test('formatting and links count visible text; owned images and their labels contribute zero',()=>{
 for(const markdown of ['你好 Synca 2026!','**你好 Synca 2026!**','# 你好 Synca 2026!','- 你好 Synca 2026!'])
  assert.deepEqual(countTextStatistics(editorStatisticsText(markdownToEditor(markdown))),{words:4,charactersWithoutSpaces:12,charactersWithSpaces:14});
 assert.equal(editorStatisticsText(markdownToEditor('[官网](https://example.com/hidden)')),'官网');
 assert.deepEqual(countTextStatistics(editorStatisticsText(markdownToEditor('![说明](synca-image:11111111-1111-4111-8111-111111111111)'))),{words:0,charactersWithoutSpaces:0,charactersWithSpaces:0});
});
test('table boundaries separate words without adding counted spaces; code text remains visible',()=>{
 const table='| a | 你好 |\n| --- | --- |\n| b | 2026 |';
 assert.deepEqual(countTextStatistics(editorStatisticsText(markdownToEditor(table))),{words:5,charactersWithoutSpaces:8,charactersWithSpaces:8});
 assert.equal(editorStatisticsText(markdownToEditor('```txt\nhello world\n```')),'hello world');
});
test('real hardBreak nodes use Synca policy; this is not a verified Joyspace soft-break claim',()=>{
 const doc:EditorNode={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'a'},{type:'hardBreak'},{type:'text',text:'b'}]}]};
 assert.equal(editorStatisticsText(doc),'a\nb');
 assert.deepEqual(countTextStatistics(editorStatisticsText(doc)),{words:2,charactersWithoutSpaces:2,charactersWithSpaces:2});
});
test('mark boundaries do not split words; raw fallback source counts because it is visible',()=>{
 const doc:EditorNode={type:'paragraph',content:[{type:'text',text:'hel'},{type:'text',text:'lo',marks:[{type:'bold'}]}]};
 assert.equal(countTextStatistics(editorStatisticsText(doc)).words,1);
 assert.equal(editorStatisticsText({type:'rawBlock',attrs:{source:'<div>literal</div>'}}),'<div>literal</div>');
});
test('selection and total use the same metric; partial-word selection is independently segmented',()=>{
 const total=countTextStatistics('你好 Synca 2026!'),selected=countTextStatistics('Synca');
 assert.deepEqual(total,{words:4,charactersWithoutSpaces:12,charactersWithSpaces:14});
 assert.deepEqual(selected,{words:1,charactersWithoutSpaces:5,charactersWithSpaces:5});
 assert.equal(countTextStatistics('hel').words,1);
 assert.equal(countTextStatistics('lo').words,1);
 assert.equal(countTextStatistics('hello').words,1); // Word counts of arbitrary slices are not additive.
});
