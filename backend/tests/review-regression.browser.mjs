// Run after backend and Web builds. Only a temporary SQLite file and loopback are used.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || '../../desktop/node_modules/playwright-core/index.mjs');
const root = mkdtempSync(join(tmpdir(), 'synca-browser-'));
cpSync(resolve(import.meta.dirname,'../certs/apple'),join(root,'certs/apple'),{recursive:true});
process.chdir(root);
Object.assign(process.env, {DB_PATH: join(root, 'test.sqlite'), APNS_ENABLED: 'false', SYNCA_PAIMON_ENABLED: 'false', SYNCA_EMAIL_AUTH_ENABLED:'false'});
const { runMigrations } = await import('../dist/src/migrate.js');
await runMigrations();
const { db, sqlite } = await import('../dist/src/db.js');
const { createUser, createSession, createMessage, getMessage, listMessages } = await import('../dist/src/store.js');
const { writeScratchpad, readScratchpad } = await import('../dist/src/scratchpad.js');
const { buildAccessStatus } = await import('../dist/src/access.js');
const { scheduleFor } = await import('../dist/src/schedule.js');
const {default: app} = await import('../dist/src/app.js');
const server = express().use(express.static(resolve(import.meta.dirname,'../../web/dist'))).use(app).listen(0,'127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const errors = [];
let browser;
async function until(check) {
  const end = Date.now() + 9000;
  while (!await check()) {
    if (Date.now() > end) throw Error('Timed out ' + check.toString());
    await delay(30);
  }
}
async function scenario(name, setup) {
  const userId = randomUUID(), token = randomUUID(), other = randomUUID();
  await createUser({id:userId,appleUserId:null,nickname:'Demo',now:new Date().toISOString()});
  await createSession(token,userId);
  await createSession(other,userId);
  const ctx = await browser.newContext({serviceWorkers:'block'});
  await ctx.addInitScript(({token,userId}) => {
    localStorage.setItem('authToken',token);
    localStorage.setItem('userId',userId);
    localStorage.setItem('synca.language','zh-Hans');
  },{token,userId});
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/sync/events')return route.fulfill({status:503,body:''});
    return route.continue();
  });
  const page=await ctx.newPage();
  page.on('pageerror',err=>errors.push(err));
  page.setDefaultTimeout(15000);
  try {
    await setup(page,userId,ctx,other);
    assert.deepEqual(errors,[]);
    console.log('PASS',name);
  } finally { await ctx.close(); }
}
try {
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  for(const op of ['text','collect'])await scenario('stale delete after '+op,async(p,userId,ctx,other)=>{
    const id=randomUUID();
    await createMessage({id,userId,type:'text',textContent:'old',isCollected:false,now:new Date().toISOString()});
    const before=await getMessage(id);
    await p.goto(origin);
    const row=p.locator('[data-message-id]').first();
    await row.hover();await row.locator('button[title="删除"]').click();
    const dialog=p.getByRole('dialog');
    await dialog.waitFor();
    const res=await ctx.request.patch(origin+'/messages/'+id+'/'+op,{
      headers:{Authorization:'Bearer '+other,'X-Synca-Features':'collections'},
      data:{expectedUpdatedAt:before.updatedAt,...(op==='text'?{textContent:'updated'}:{})}
    });
    assert.equal(res.status(),200);
    const pending=p.waitForResponse(r=>r.request().method()==='DELETE');
    await dialog.getByRole('button',{name:'删除',exact:true}).click();
    const result=await pending;
    assert.equal(result.status(),409);
    assert.equal(result.request().postDataJSON().expectedUpdatedAt,before.updatedAt);
    const current=await getMessage(id);
    assert.equal(current.isDeleted,false);
    assert.equal(current.textContent,op==='text'?'updated':'old');
    assert.equal(!!current.collectedAt,op==='collect');
  });
  await scenario('retry after commit and send identical text again',async(p,userId)=>{
    const ids=[];
    await p.route(origin+'/messages',async route=>{
      if(route.request().method()!=='POST')return route.fallback();
      ids.push(route.request().postDataJSON().mutationId);
      const response=await route.fetch({maxRetries:0});
      if(ids.length===1)return route.abort('failed');
      return route.fulfill({response});
    });
    await p.goto(origin);
    const input=p.locator('.input-bar textarea'),send=p.locator('.input-bar .send-btn');
    await input.fill('same');await send.click();
    await until(async()=>ids.length===1&&await send.isEnabled());
    assert.equal(await input.inputValue(),'same');
    await send.click();await until(async()=>await input.inputValue()==='');
    assert.equal((await listMessages({userId})).length,1);
    assert.equal((await buildAccessStatus(userId)).todayUsed,1);
    await input.fill('same');await send.click();await until(async()=>await input.inputValue()==='');
    assert.equal((await listMessages({userId})).length,2);
    assert.ok(ids[0]);assert.equal(ids[0],ids[1]);assert.notEqual(ids[1],ids[2]);
  });
  await scenario('last schedule selection wins',async(p,userId)=>{
    const pending=Promise.withResolvers();
    const ranges=[];
    await p.route(origin+'/messages/schedule',async route=>{
      if(route.request().method()==='PATCH'){
        ranges.push(route.request().postDataJSON().range);
        if(ranges.length===1)await pending.promise;
      }
      return route.fallback();
    });
    await p.goto(origin);
    await p.locator('.category-top-level').filter({hasText:'日程'}).first().click();
    const select=p.locator('.agenda-select');
    const choose=async name=>{
      await select.getByRole('combobox').click();
      await select.getByRole('option',{name,exact:true}).click();
    };
    try {await choose('今天');await until(()=>ranges.length===1);await choose('明天');}
    finally {pending.resolve();}
    await until(async()=>(await scheduleFor(userId)).range==='tomorrow');
    assert.deepEqual(ranges,['today','tomorrow']);
    assert.match(await select.innerText(),/明天/);
  });
  await scenario('one cold streamed request, bounded render and forward/backward keyboard focus',async(p,userId)=>{
    const rows=1200;
    const category=sqlite.prepare('SELECT id FROM message_categories WHERE user_id=? AND is_default=1').get(userId);
    const insert=sqlite.prepare("INSERT INTO messages(id,user_id,category_id,type,text_content,created_at,updated_at) VALUES(?,?,?,'text',?,?,?)");
    const ids=Array.from({length:rows},()=>randomUUID());
    sqlite.transaction(()=>ids.forEach((id,i)=>{
      const stamp=new Date(Date.UTC(2026,0,1,0,i)).toISOString();
      insert.run(id,userId,category.id,'列表项 '+i,stamp,stamp);
    }))();
    let requests=0;
    p.on('request',req=>{
      const url=new URL(req.url());
      if(url.pathname==='/messages'&&url.searchParams.has('pageSize'))requests++;
    });
    await p.goto(origin);
    const list=p.locator('.message-list');
    const row=i=>p.locator('[data-message-id="'+ids[i]+'"]');
    await row(rows-1).waitFor();
    assert.equal(requests,1);
    assert.equal(await p.locator('[aria-controls=inline-inbox-records] .inline-library-count').textContent(),'1200');
    assert.ok(await list.locator('[data-message-id]').count()<96);
    await list.evaluate(el=>{el.dispatchEvent(new WheelEvent('wheel',{deltaY:-100}));el.scrollTop=0;});
    await row(0).focus();
    await row(0).evaluate(el=>el.parentElement.nextElementSibling.focus());
    await until(()=>row(16).evaluate(el=>el===document.activeElement));
    await row(16).evaluate(el=>{
      // Pick an unvisited group behind the last mounted records.
      const hidden=el.parentElement.parentElement.querySelectorAll('div[tabindex="0"]');
      hidden[hidden.length-1].focus();
    });
    await until(()=>p.evaluate(()=>document.activeElement.matches('[data-message-id]')));
    const focus=await p.evaluate(()=>document.activeElement.dataset.messageId);
    const index=ids.indexOf(focus);
    assert.ok(index>200 && index%16===0);
    await p.evaluate(()=>{
      const adjacent=document.activeElement.parentElement.previousElementSibling;
      const hidden=adjacent.hasAttribute('tabindex')?adjacent:adjacent.previousElementSibling;
      hidden.focus();
    });
    await until(()=>p.evaluate(()=>document.activeElement.matches('[data-message-id]')));
    const backwards=ids.indexOf(await p.evaluate(()=>document.activeElement.dataset.messageId));
    assert.ok(backwards>=index-17 && backwards<index && backwards%16===15);
  });
  await scenario('paged feed, concurrent writes, search, keyboard, collapse and removal',async(p,userId)=>{
    const rows=1200;
    const category=sqlite.prepare('SELECT id FROM message_categories WHERE user_id=? AND is_default=1').get(userId);
    const insert=sqlite.prepare("INSERT INTO messages(id,user_id,category_id,type,text_content,created_at,updated_at) VALUES(?,?,?,'text',?,?,?)");
    const ids=Array.from({length:rows},()=>randomUUID());
    const stamp=i=>new Date(Date.UTC(2026,0,1,0,i)).toISOString();
    sqlite.transaction(()=>{
      for(let i=0;i<rows;i++)insert.run(ids[i],userId,category.id,'合成记录 '+i,stamp(i),stamp(i));
    })();
    let pages=0;
    await p.route('**/messages?*',async route=>{
      if(!new URL(route.request().url()).searchParams.has('pageSize'))return route.fallback();
      const url=new URL(route.request().url());
      assert.equal(url.searchParams.get('batch'),'1');
      // Force the oldest supported paging response for the first request.
      // The second uses the normal transport while the server is changing.
      if (pages===0) url.searchParams.delete('batch');
      const r=await route.fetch({url:url.href});
      assert.equal(r.status(),200);
      assert.ok((await r.json()).messages.length<=(pages===0 ? 500 : 700));
      if (++pages===1) {
        sqlite.prepare("UPDATE messages SET text_content='中途更改的文稿', updated_at=? WHERE id=?").run(stamp(rows),ids[312]);
        sqlite.prepare("UPDATE messages SET text_content=NULL, is_deleted=1, updated_at=? WHERE id=?").run(stamp(rows+1),ids[101]);
      }
      await route.fulfill({response:r});
    });
    await p.goto(origin);
    const row=i=>p.locator('[data-message-id="'+ids[i]+'"]');
    const list=p.locator('.message-list');
    await row(rows-1).waitFor();
    const toggle=p.locator('[aria-controls=inline-inbox-records]');
    await until(async()=>await toggle.locator('.inline-library-count').textContent()==='1199');
    assert.equal(pages,2);
    assert.ok(await p.locator('[data-message-id]').count()<96);
    const inView=locator=>locator.evaluate(el=>{
      const r=el.getBoundingClientRect(), scope=el.closest('.message-list').getBoundingClientRect();
      return r.top>=scope.top-1&&r.bottom<=scope.bottom+1;
    });
    await until(()=>inView(row(rows-1)));
    await toggle.click();
    assert.equal(await p.locator('[data-message-id]').count(),0);
    await p.locator('.search-trigger').click();
    await p.locator('.message-search-field input').fill('中途更改的文稿');
    await p.locator('.message-search-result').first().click();
    await p.locator('[data-message-id="'+ids[312]+'"].search-target').waitFor();
    await until(()=>inView(row(312)));
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await list.evaluate(el=>{el.dispatchEvent(new WheelEvent('wheel',{deltaY:-100}));el.scrollTop=0;});
    await row(0).waitFor();
    await until(()=>inView(row(0)));
    await row(0).focus();
    await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(()=>document.activeElement.closest('[data-message-id]')?.dataset.messageId),ids[0]);
    await list.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    const last=row(rows-1);
    await until(()=>inView(last));
    await last.hover();
    await last.locator('button[title="删除"]').click();
    await p.getByRole('dialog').getByRole('button',{name:'删除',exact:true}).click();
    await last.waitFor({state:'detached'});
    await until(()=>inView(row(rows-2)));
    assert.equal(await toggle.locator('.inline-library-count').textContent(),'1198');
  });
  await scenario('viewport image loading, four active transfers and warm remount',async(p,userId)=>{
    const category=sqlite.prepare('SELECT id FROM message_categories WHERE user_id=? AND is_default=1').get(userId);
    const insert=sqlite.prepare("INSERT INTO messages(id,user_id,category_id,type,image_path,created_at,updated_at) VALUES(?,?,?,'image',?,?,?)");
    const ids=Array.from({length:80},()=>randomUUID());
    sqlite.transaction(()=>ids.forEach((id,i)=>{
      const stamp=new Date(Date.UTC(2026,0,1,0,i)).toISOString();
      insert.run(id,userId,category.id,'test-'+i+'.png',stamp,stamp);
    }))();
    let active=0,peak=0;
    const requests=[];
    await p.route('**/api/media/test-*',async route=>{
      active++;
      peak=Math.max(peak,active);
      requests.push(route.request().url());
      await delay(60);
      active--;
      await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="teal"/></svg>'});
    });
    await p.goto(origin);
    const last=p.locator('[data-message-id="'+ids.at(-1)+'"] img');
    await last.waitFor();
    await until(()=>active===0);
    await delay(150);
    assert.ok(peak>0 && peak<=4);
    const first=requests.length;
    assert.ok(first>0 && first<16);
    const toggle=p.locator('[aria-controls=inline-inbox-records]');
    await p.locator('[data-category-id="'+category.id+'"]').click();
    await last.waitFor();
    await delay(250);
    assert.equal(requests.length,first);
    await p.locator('.message-list').evaluate(el=>{el.dispatchEvent(new WheelEvent('wheel',{deltaY:-100}));el.scrollTop=0;});
    await p.locator('[data-message-id="'+ids[0]+'"] img').waitFor();
    await until(()=>active===0);
    assert.ok(peak<=4 && requests.length>first && new Set(requests).size===requests.length);
    assert.equal(await toggle.locator('.inline-library-count').textContent(),'80');
  });
  await scenario('lost scratchpad response, undo and reload',async(p,userId)=>{
    await writeScratchpad(userId,{content:'初稿',expectedRevision:0,mutationId:randomUUID()});
    const pending=Promise.withResolvers();
    let accepted=false;
    await p.route(origin+'/scratchpad',async route=>{
      if(route.request().method()!=='PUT'||accepted)return route.fallback();
      const response=await route.fetch({maxRetries:0});assert.equal(response.status(),200);
      accepted=true;await pending.promise;return route.abort('failed');
    });
    await p.goto(origin);
    const scratch=p.locator('.category-top-level').filter({hasText:'便笺'}).first();
    await scratch.click();
    const editor=p.locator('.scratchpad .scratch-editor');
    await until(async()=>(await editor.innerText()).trim()==='初稿');
    try {
      await editor.click();await p.keyboard.press('End');await p.keyboard.insertText('X');
      await until(()=>accepted);
      assert.equal((await readScratchpad(userId)).content,'初稿X');
      await p.keyboard.press('Backspace');
      await until(async()=>(await editor.innerText()).trim()==='初稿');
      assert.ok(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.includes(':draft:'))));
    } finally {pending.resolve();}
    await p.reload();
    await scratch.click();
    await until(async()=>(await readScratchpad(userId)).content==='初稿');
    assert.equal((await editor.innerText()).trim(),'初稿');
  });
} finally {
  await browser?.close();
  server.closeAllConnections();server.close();
  await db.destroy();process.chdir(tmpdir());rmSync(root,{recursive:true,force:true});
}
