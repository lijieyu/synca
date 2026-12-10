// Real shared renderer surface with synthetic data; never edits an actual user's note.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const origin=process.env.NOTE_TEST_ORIGIN||'http://127.0.0.1:5188';
const output=process.env.NOTE_TEST_OUTPUT||'/tmp/synca-note-placeholder';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const results=[];
try{
 for(const dark of [false,true]){
  const context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await context.addInitScript(()=>{localStorage.setItem('synca.language','zh-Hans');if(!localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3'))localStorage.setItem('fixture.r3.cloud:acceptance-editor-r3',JSON.stringify({content:'',revision:1,updatedAt:'2026-11-30T03:32:00+08:00'}));});
  const page=await context.newPage();
  const errors=[];page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
  await page.goto(origin+'/tests/acceptance-fixture.html'+(dark?'?dark=1':''));
  await page.getByRole('button',{name:'便笺',exact:true}).click();
  const editor=page.locator('.scratch-editor');await editor.waitFor();
  const rootHint=()=>editor.evaluate(el=>getComputedStyle(el,'::before').content);
  const headingHint=()=>editor.locator('h1,h2,h3,h4,h5,h6').first().evaluate(el=>getComputedStyle(el,'::before').content);
  assert.match(await rootHint(),/记下想法/);
  const blankGeometry=await editor.evaluate(el=>{const s=getComputedStyle(el);return {padding:s.padding,fontSize:s.fontSize,lineHeight:s.lineHeight,float:getComputedStyle(el,'::before').cssFloat};});
  await page.screenshot({path:output+`/${dark?'dark':'light'}-blank.png`});
  await editor.pressSequentially('# ');
  await page.screenshot({path:output+`/${dark?'dark':'light'}-heading.png`});
  assert.ok(!/记下想法/.test(await rootHint()),'An empty heading must not resurrect the whole-note placeholder');
  assert.equal(await headingHint(),'"一级标题"');
  await editor.pressSequentially('标题正文');assert.equal(await headingHint(),'none');
  await editor.press('Shift+Home');await editor.press('Backspace');
  assert.equal(await headingHint(),'"一级标题"');
  await editor.press('Backspace');assert.equal(await editor.locator('h1').count(),0);
  assert.equal(await editor.locator('[data-heading-placeholder]').count(),0);
  await editor.press('Meta+a');await editor.press('Backspace');
  await editor.pressSequentially('# ');await editor.press('Meta+z');
  assert.equal(await editor.locator('h1').count(),0);assert.equal(await editor.innerText(),'# ');
  async function clear(){await editor.press('Meta+a');await editor.press('Backspace');await editor.press('Backspace');}
  await clear();
  for(const [level,label] of ['一级标题','二级标题','三级标题','四级标题','五级标题','六级标题'].entries()){
   await editor.pressSequentially('#'.repeat(level+1)+' ');
   assert.equal(await editor.locator('h'+(level+1)).count(),1);
   assert.equal(await headingHint(),JSON.stringify(label));
   assert.ok(!/记下想法/.test(await rootHint()));
   await clear();
  }
  for(const [shortcut,selector] of [['- ','ul'],['1. ','ol'],['> ','blockquote'],['``` ','pre']]){
   await editor.pressSequentially(shortcut);assert.equal(await editor.locator(selector).count(),1,shortcut);
   assert.ok(!/记下想法/.test(await rootHint()),shortcut+' should keep structural feedback');await clear();
  }
  for(const shortcut of ['- ','1. ','- [ ] ','> ']){
   await clear();await editor.pressSequentially(shortcut+'内容');
   await editor.press('Backspace');await editor.press('Backspace');
   assert.ok(!/记下想法/.test(await rootHint()),'Keep empty formatted blocks distinct from a blank note');
   await editor.press('Backspace');
   const emptyBlocks=await editor.evaluate(el=>el.editor.getJSON());
   assert.ok(emptyBlocks.content.length>=1,'Exiting a cleared block leaves an editable paragraph');
   if(!shortcut.startsWith('>'))assert.equal(emptyBlocks.content.length,1,'Lists must not create an extra trailing blank paragraph');
   assert.ok(emptyBlocks.content.every(node=>node.type==='paragraph'&&!node.content?.length));
   await page.screenshot({path:output+`/${dark?'dark':'light'}-cleared-${shortcut.startsWith('1')?'ordered':shortcut.startsWith('>')?'quote':shortcut.includes('[')?'task':'bullet'}.png`});
   assert.match(await rootHint(),/记下想法/,'Deleting and exiting '+shortcut+' must restore the note hint');
   await editor.press('Meta+z');assert.ok(!/记下想法/.test(await rootHint()),'Undo restores the original format/content');
   await editor.press('Shift+Meta+z');assert.match(await rootHint(),/记下想法/,'Redo restores the empty-note hint');
   await editor.press('Enter');assert.match(await rootHint(),/记下想法/,'Several blank paragraphs still form a blank note');
   const beforeSwitch=await editor.evaluate(el=>({doc:el.editor.getJSON(),selection:el.editor.state.selection.from}));
   assert.ok(beforeSwitch.selection>1,'Reproduce a caret on a later blank line');
   await page.getByRole('button',{name:'资料库',exact:true}).click();
   await page.getByRole('button',{name:'便笺',exact:true}).click();
   await page.waitForFunction(()=>document.activeElement?.classList.contains('scratch-editor'));
   assert.equal(await editor.evaluate(el=>el.editor.state.selection.from),1,'Returning to a blank note places the caret on its first line');
   assert.deepEqual(await editor.evaluate(el=>el.editor.getJSON()),beforeSwitch.doc,'Refocusing must preserve the document');
   await editor.pressSequentially('继续输入');assert.equal(await rootHint(),'none');
   await editor.press('ArrowLeft');
   await page.waitForFunction(()=>document.querySelector('.scratch-editor').editor.state.selection.from===4);
   const contentSelection=await editor.evaluate(el=>el.editor.state.selection.from);
   await page.getByRole('button',{name:'资料库',exact:true}).click();
   await page.getByRole('button',{name:'便笺',exact:true}).click();
   await page.waitForFunction(()=>document.activeElement?.classList.contains('scratch-editor'));
   assert.equal(await editor.evaluate(el=>el.editor.state.selection.from),contentSelection,'Nonblank notes retain their selection');
  }
  await clear();
  await editor.pressSequentially('## ');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3')).content.includes('##'));
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('fixture.r3.cloud:acceptance-editor-r3')).content);
  assert.ok(!/标题|记下想法/.test(saved),'Hints must not be saved as note content');
  await page.reload();await editor.waitFor();
  assert.equal(await headingHint(),'"二级标题"','Reload restores the empty heading, not the general hint');
  assert.ok(!/记下想法/.test(await rootHint()));
  for(const [language,hint] of [['en','Heading 2'],['zh-Hant','二級標題'],['zh-Hans','二级标题']]){
   await page.evaluate(async language=>{const {default:i18n}=await import('/src/i18n.ts');await i18n.changeLanguage(language);},language);
   await page.waitForFunction(hint=>document.querySelector('[data-heading-placeholder]')?.getAttribute('data-heading-placeholder')===hint,hint);
   assert.equal(await headingHint(),JSON.stringify(hint));
  }
  for(const width of [900,1600]){
   await page.setViewportSize({width,height:800});
   const box=await editor.locator('h2').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width);
   await page.screenshot({path:output+`/${dark?'dark':'light'}-heading-${width}.png`});
  }
  await page.setViewportSize({width:1280,height:800});
  await editor.click();await editor.pressSequentially('格式正确，提示不会保存到内容里。');
  await page.screenshot({path:output+`/${dark?'dark':'light'}-typed.png`});
  assert.deepEqual(errors,[]);
  results.push({theme:dark?'dark':'light',blankGeometry,savedEmptyHeading:saved,status:'PASS'});
  await context.close();
 }
 await writeFile(output+'/results.json',JSON.stringify(results,null,2));
 console.log(JSON.stringify(results,null,2));
}finally{await browser.close();}
