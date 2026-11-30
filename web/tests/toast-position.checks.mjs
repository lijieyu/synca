export async function toastPositionChecks({fixture,check,assert,out}) {
 await check('toast timer survives a changed close callback',async()=>{
  const f=await fixture(),p=f.page;
  try {
   const now=Date.now();
   await p.clock.install({time:now});
   await p.clock.pauseAt(now+1000);
   const show=()=>p.evaluate(async()=>(await import('/tests/toast-fixture.tsx')).showToast('Saved','success',{}));
   await show();
   const toast=p.locator('.app-toast:visible').filter({hasText:'Saved'});
   await toast.waitFor();
   await p.clock.runFor(1100);
   await show(); // Same message and component, newly allocated onClose.
   await p.clock.runFor(390);
   assert.equal(await toast.count(),1);
   await p.clock.runFor(60);
   await toast.waitFor({state:'hidden'});
   for (const [message, duration, expected] of [
    ['Could not save', undefined, 4000],
    ['Copy your draft somewhere safe and retry', 5000, 5000],
    ['Storage is full. Remove unused attachments and retry.', 6000, 6000]
   ]) {
    await p.evaluate(async({message,duration})=>
     (await import('/tests/toast-fixture.tsx')).showToast(message,'error',{duration}),{message,duration});
    const error=p.getByRole('alert').filter({hasText:message});
    await error.waitFor();
    await p.clock.runFor(expected-10);
    assert.equal(await error.count(),1);
    await p.clock.runFor(60);
    await error.waitFor({state:'hidden'});
   }
   assert.deepEqual(f.errors,[]);
  } finally {await f.ctx.close();}
 });
 for(const desktop of [false,'macOS','Windows'])await check(`windowed English sync toast ${desktop||'Web'}`,async()=>{
  const width=1030;
  const f=await fixture(width,800,desktop),p=f.page;
  try {
   await p.evaluate(async()=>{const {default:i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('en');});
   await p.locator('[data-category-id=work]').click();
   const title=p.locator('.stream-heading h1');
   await title.evaluate(el=>{el.textContent='TinyWorks';});
   const titleBefore=await title.boundingBox();
   const header=await p.locator('.calm-main>.header').boundingBox();
   const summary=p.locator('.stream-summary');
   const summaryBefore=await summary.boundingBox();
   await p.getByRole('button',{name:'Sync',exact:true}).click();
   const toast=p.locator('.app-toast:visible').filter({hasText:'Synced'});
   await toast.waitFor();
   const rect=await toast.boundingBox();
   assert(Math.abs(rect.x+rect.width/2-width/2)<1,'whole-window horizontal center');
   assert(Math.abs(rect.y+rect.height/2-header.y-header.height/2)<1,
    `narrow-window sync toast should stay on the header: toast y=${rect.y}, header bottom=${header.y+header.height}`);
   assert.deepEqual(await title.boundingBox(),titleBefore);
   assert.deepEqual(await summary.boundingBox(),summaryBefore);
   assert.equal(await summary.evaluate(el=>getComputedStyle(el).opacity),'1','overlapping count stays visible beneath the toast');
   if(out)await p.screenshot({path:out+`/sync-windowed-${desktop||'web'}.png`,animations:'disabled'});
   await toast.waitFor({state:'hidden'});
   assert.equal(await summary.evaluate(el=>getComputedStyle(el).opacity),'1');
   assert.deepEqual(f.errors,[]);
  }finally{await f.ctx.close();}
 });
 for(const desktop of [false,'macOS'])for(const [width,height] of [[1280,800],[640,500]])await check(`unified toast ${desktop||'Web'} ${width}`,async()=>{
  const f=await fixture(width,height,desktop),p=f.page;
  try{
   if(desktop)await p.evaluate(()=>document.documentElement.setAttribute('data-appearance','dark'));
   const show=async(message,variant='success')=>{await p.evaluate(async({message,variant})=>(await import('/tests/toast-fixture.tsx')).showToast(message,variant),{message,variant});await p.getByText(message,{exact:true}).waitFor();await p.waitForTimeout(350);return p.getByText(message,{exact:true});};
   await p.getByRole('button',{name:'同步',exact:true}).click();
   const syncToast=p.locator('.app-toast:visible').filter({hasText:'同步成功'});
   await syncToast.waitFor();
   const sync=await syncToast.boundingBox();
   assert(Math.abs(sync.x+sync.width/2-width/2)<1,'sync toast uses the window center');
   const toast=await show('Text saved');const box=await toast.boundingBox();
   assert(Math.abs(box.x+box.width/2-sync.x-sync.width/2)<1,'save and sync must share horizontal center');
   if(width===1280)assert(Math.abs(box.y+box.height/2-sync.y-sync.height/2)<1,'save and sync share vertical center when the header fits');
   assert.equal(await toast.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(24, 117, 44)');
   if(out)await p.screenshot({path:`${out}/toast-${desktop||'web'}-${width}-success.png`});
   if(width===1280){await p.getByRole('separator').focus();await p.keyboard.press('End');await p.waitForTimeout(100);const moved=await toast.boundingBox();assert(Math.abs(moved.x+moved.width/2-width/2)<1,'window center ignores sidebar resizing');}
   const error=await show('Could not copy. Check clipboard permissions, or open the image and save it.','error');const e=await error.boundingBox(),h=await p.locator('.calm-main>.header').boundingBox();
   assert.equal(await error.getAttribute('role'),'alert');assert.equal(await error.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(180, 35, 24)');
   assert(Math.abs(e.x+e.width/2-width/2)<1);assert(e.x>=16&&e.x+e.width<=width-16);assert(e.y+e.height<h.y+h.height-4||e.y>=h.y+h.height+8,'toast must not straddle header divider');
   const actions=await p.locator('.header-actions').boundingBox();assert(e.y>=actions.y+actions.height||e.x+e.width<=actions.x,'error must not cover header controls');
   if(out)await p.screenshot({path:`${out}/toast-${desktop||'web'}-${width}-error.png`});
   await p.locator('.account-entry').click();await p.getByRole('menuitem',{name:/^(设置|Settings|設定)$/}).click();await show('Saved');const notice=await p.getByText('Saved',{exact:true}).boundingBox();assert(Math.abs(notice.x+notice.width/2-width/2)<1,'settings toast also uses the window center');
   assert.deepEqual(f.errors,[]);
  }finally{await f.ctx.close();}
 });
 for(const desktop of [false,'macOS'])await check(`unified toast actual actions ${desktop||'Web'}`,async()=>{
  const f=await fixture(1280,800,desktop),p=f.page;
  try{
   const row=p.locator('[data-message-id=r2]');await row.hover();await row.getByRole('button',{name:'编辑文本',exact:true}).click();
   await p.locator('.message-editor-input').fill('保存后检查提示位置');await p.locator('.message-editor-input').press('Control+Enter');await p.locator('.message-editor-input').waitFor({state:'detached'});
   const saved=p.locator('.app-toast:visible');await saved.waitFor();assert.equal(await saved.getAttribute('role'),'status');
   let box=await saved.boundingBox(),header=await p.locator('.calm-main>.header').boundingBox();assert(Math.abs(box.y+box.height/2-header.y-header.height/2)<1);
   await saved.waitFor({state:'hidden'});
   await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('fixture clipboard denied');}}}));
   await row.hover();await row.locator('.message-copy').click();await p.locator('.app-toast[data-variant=error]:visible').waitFor();
   await f.ctx.route('**/messages',route=>route.request().method()==='POST'?route.fulfill({status:503,json:{error:'fixture_unavailable'}}):route.fallback());
   const input=p.locator('.input-bar textarea');await input.fill('发送失败也不丢草稿');await input.press('Enter');
   await p.waitForFunction(()=>document.querySelectorAll('.app-toast[data-variant=error]').length===2);assert.equal(await p.locator('.app-toast:visible').count(),1);assert.equal(await input.inputValue(),'发送失败也不丢草稿');
   if(out)await p.screenshot({path:`${out}/toast-actual-${desktop||'web'}-send-error.png`});
   assert.deepEqual(f.errors,[]);
  }finally{await f.ctx.close();}
 });
 await check('unified toast mobile bounds',async()=>{
  const f=await fixture(390,844),p=f.page;
  try{await p.evaluate(async()=>(await import('/tests/toast-fixture.tsx')).showToast('Could not copy. Check clipboard permissions, or open the image and save it.','error'));const toast=p.locator('.app-toast');await toast.waitFor();const box=await toast.boundingBox(),header=await p.locator('.calm-main>.header').boundingBox();assert(box.x>=8&&box.x+box.width<=382);assert(box.y>=header.y+header.height+8);if(out)await p.screenshot({path:out+'/toast-mobile-error.png'});assert.deepEqual(f.errors,[]);}finally{await f.ctx.close();}
 });

}
