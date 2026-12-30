import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from '../../desktop/node_modules/playwright-core/index.mjs';
const resources=new URL('../../ios/Synca/iOS/NoteEditor/',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:680},hasTouch:true});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const origins=[];
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());origins.push(url.href);
  if(url.origin!=='https://note.test'||!['/SyncaNote.html','/SyncaNote.js'].includes(url.pathname))return route.abort();
  return route.fulfill({body:await readFile(new URL(url.pathname.slice(1),resources)),contentType:url.pathname.endsWith('.js')?'application/javascript':'text/html'});
 });
 await page.addInitScript(()=>{window.events=[];window.webkit={messageHandlers:{note:{postMessage:e=>window.events.push(e)}}};});
 await page.goto('https://note.test/SyncaNote.html');
 const ids=['e873dec7-a966-4f4b-8e43-000000000001','e873dec7-a966-4f4b-8e43-000000000002'];
 const row=ids.map(id=>'![](synca-image:'+id+')').join(' ');
 const source=['# Heading','Inline `demo-value`','- [ ] todo','```js\nconst n = 1\n```','| A | B |\n|---|---|\n| apple | apple |',row,'<script>window.injected=true</script>','End'].join('\n\n');
 await page.evaluate(source=>window.startNote({source,session:'test',labels:{editor:'Note',left:'left',right:'right',remove:'remove',actions:'actions',image:'preview',task:'toggle',drag:'move',copy:'copy'}}),source);
 const events=async()=>page.evaluate(()=>window.events);
 for(const scheme of ['light','dark']){
  await page.evaluate(scheme=>document.documentElement.style.colorScheme=scheme,scheme);
  for(const selector of ['pre','p code','th']){
   const actual=await page.locator(selector).first().evaluate(el=>getComputedStyle(el).backgroundColor);
   assert.equal(actual,scheme==='dark'?'rgb(48, 48, 48)':'rgb(242, 242, 242)');
  }
 }
 await page.evaluate(()=>document.documentElement.style.colorScheme='light');
 assert.equal((await events()).filter(e=>e.type==='edit').length,0);
 for(const selector of ['h1','pre code','table','.task-list-item','[data-image-row]'])assert.ok(await page.locator(selector).count(),selector);
 assert.equal(await page.locator('.picture img').first().getAttribute('src'),'synca-note://asset/'+ids[0]);
 const action=(name,value='')=>page.evaluate(([name,value])=>window.noteAction(name,value),[name,value]);
 await action('search','apple');await action('move','1');
 assert.equal((await events()).filter(e=>e.type==='hits').at(-1).index,1);
 await page.locator('input[type=checkbox]').click();
 assert.match((await events()).filter(e=>e.type==='edit').at(-1).source,/- \[x\] todo/);
 await page.locator('summary').first().click();await page.getByRole('button',{name:'remove',exact:true}).click();
 assert.equal(await page.locator('.picture').count(),1);
 // A surviving thumbnail must request the reading resolution immediately,
 // and fall back to compact pixels when its sibling returns.
 assert.equal(await page.locator('.picture img').getAttribute('src'),'synca-note://asset/'+ids[1]+'?layout=single');
 await action('undo');assert.equal(await page.locator('.picture').count(),2);
 assert.deepEqual(await page.locator('.picture img').evaluateAll(imgs=>imgs.map(img=>img.getAttribute('src'))),ids.map(id=>'synca-note://asset/'+id));
 await page.getByText('End',{exact:true}).click();await page.keyboard.press('End');const marker='0e1934d2-ec04-4755-b39b-17a67fd8d060';
 const bookmark=await page.evaluate(marker=>window.captureNoteAnchor(marker),marker);
 assert.ok(bookmark.template.includes('![](synca-image:'+marker+')'));
 const remote='Prefix from cloud\n\n'+bookmark.base;
 await action('replace',JSON.stringify({source:remote,expected:bookmark.base,generation:1}));
 assert.ok(await page.locator('.tiptap').evaluate(el=>el===document.activeElement));
 assert.equal(await page.evaluate(()=>window.getSelection().anchorNode?.textContent),'End');
 await page.evaluate(([marker,id])=>window.insertNoteImages(marker,[id]),[marker,ids[0]]);
 assert.equal(await page.locator('[data-image-row]').count(),2);
 assert.equal(await page.locator('[data-image-row]').last().locator('.picture img').getAttribute('src'),'synca-note://asset/'+ids[0]+'?layout=single');
 const drag=await page.locator('.handle').first().boundingBox();
 const second=await page.locator('.image-tile').nth(1).boundingBox();
 await page.mouse.move(drag.x+18,drag.y+18);
 await page.mouse.down();
 await page.mouse.move(second.x+second.width-3,second.y+second.height/2,{steps:10});await page.mouse.up();
 assert.equal(await page.locator('.picture img').first().getAttribute('src'),'synca-note://asset/'+ids[1]);
 const latest=(await events()).filter(e=>e.type==='edit').at(-1).source;
 await page.locator('.tiptap').dispatchEvent('compositionstart');
 await page.getByText('End',{exact:true}).click();await page.keyboard.press('End');
 const countBeforeComposition=(await events()).filter(e=>e.type==='edit').length;
 await page.keyboard.insertText('pin');
 assert.equal((await events()).filter(e=>e.type==='edit').length,countBeforeComposition);
 await action('replace',JSON.stringify({source:'cloud',expected:latest,generation:2}));
 assert.equal((await events()).at(-1).type,'resend');assert.ok(await page.locator('h1').count());
 await page.locator('.tiptap').dispatchEvent('compositionend');
 await page.waitForFunction(()=>window.events.some(e=>e.type==='composition'&&!e.active));
 await action('replace',JSON.stringify({source:'cloud',expected:'old',generation:1}));
 assert.equal((await events()).at(-1).type,'resend');
 assert.ok((await events()).filter(e=>e.type==='edit').at(-1).source.includes('Endpin'));
 assert.ok(latest.includes('<script>window.injected=true</script>'));
 assert.equal(await page.evaluate(()=>window.injected),undefined);
 assert.equal((await events()).filter(e=>e.type==='error').length,0);assert.deepEqual(errors,[]);
 assert.ok(origins.every(url=>url.startsWith('https://note.test/')||ids.some(id=>url==='synca-note://asset/'+id||url==='synca-note://asset/'+id+'?layout=single')));
 await page.reload();
 const spacing='- one\n* two\n+ three\n\n\n\n- four';
 await page.evaluate(source=>window.startNote({source,session:'spacing',labels:{editor:'Note'}}),spacing);
 const editor=page.locator('.tiptap');
 assert.equal(await editor.locator(':scope > p').count(),1);
 await editor.focus();
 await editor.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(r)});
 await page.waitForTimeout(50);
 const copied=await editor.evaluate(el=>{const data=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return data.getData('text/plain')});
 assert.equal(copied,spacing);
 await page.reload();
 await page.evaluate(()=>window.startNote({
  source:'[**Open plan**](https://example.org/notes?mode=read#plan)\n\nhttps://example.org/docs\n\n[Blocked](javascript:alert(1))',
  session:'links',labels:{editor:'Note'},
 }));
 const links=editor.locator('a[href]');
 assert.equal(await links.count(),2);
 const opened=async()=>(await events()).filter(e=>e.type==='openLink');
 await links.first().evaluate(a=>a.click());
 assert.deepEqual(await opened(),[],'Scripted clicks must not open URLs');
 // Some touch browsers also synthesize a click after a long press.
 const touch=await page.context().newCDPSession(page);
 const box=await links.last().boundingBox();
 const point={x:box.x+box.width/2,y:box.y+box.height/2};
 const dispatch=(type,touchPoints)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints});
 await dispatch('touchStart',[point]);
 await page.waitForTimeout(650);
 await dispatch('touchEnd',[]);
 await page.waitForTimeout(100);
 await dispatch('touchStart',[point]);
 await dispatch('touchMove',[{...point,y:point.y+40}]);
 await dispatch('touchEnd',[]);
 await touch.detach();
 assert.equal((await opened()).length,0,'Holding or swiping a link must not open it');
 await links.first().locator('strong').tap();
 await links.last().tap();
 assert.deepEqual(await opened(),[
  {type:'openLink',session:'links',url:'https://example.org/notes?mode=read#plan'},
  {type:'openLink',session:'links',url:'https://example.org/docs'},
 ]);
 assert.equal(await links.first().evaluate(a=>getComputedStyle(a).textDecorationLine),'none');
 assert.equal((await events()).filter(e=>e.type==='edit').length,0);
 assert.equal(page.url(),'https://note.test/SyncaNote.html');
 await page.reload();
 await page.evaluate(()=>window.startNote({source:'',session:'plus',labels:{editor:'Note'}}));
 await editor.focus();
 await editor.evaluate(el=>{const data=new DataTransfer();data.setData('text/plain','+ pasted');el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});
 assert.equal(await editor.locator('ul').getAttribute('data-bullet'),'+');
 console.log('PASS production iOS editor bundle: untouched source, headings, tasks, table, code, search, link taps and gestures, current-selection images, delete/undo and inert unknown Markdown');
}finally{await browser.close();}
