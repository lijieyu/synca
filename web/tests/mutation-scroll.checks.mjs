import path from 'node:path';
export async function mutationScrollChecks({fixture,check,assert,out}) {
 for(const platform of [false,'macOS','Windows']) await check(`mutation scroll boundaries ${platform||'Web'}`,async()=>{
  const stamp='2026-11-20T09:00:00Z';
  const records=Array.from({length:20},(_,i)=>({id:i===0?'r1':`gap-${i}`,type:'text',textContent:`Record ${i}\nA sufficiently long feed to exercise tail mutations.`,categoryId:'work',categoryName:'工作',categoryColor:'sky',isCleared:false,isDeleted:false,createdAt:`2026-11-20T09:${String(i).padStart(2,'0')}:00Z`,updatedAt:stamp}));
  const f=await fixture(1280,800,platform,records),p=f.page;
  async function bottom(label){
   await p.waitForFunction(()=>{const e=document.querySelector('.message-list');return e&&e.scrollHeight-e.scrollTop-e.clientHeight<=4;});
   const last=await p.locator('[data-message-id]').last().boundingBox();const list=await p.locator('.message-list').boundingBox();
   assert(last&&list&&list.y+list.height-last.y-last.height<40,`${label}: artificial tail gap`);
  }
  try{
   await bottom('initial');
   await p.locator('[data-message-id=gap-19]').hover();
   await p.locator('[data-message-id=gap-19]').getByRole('button',{name:'标记完成',exact:true}).click();
   await p.locator('[data-message-id=gap-19]').getByRole('button',{name:'取消完成',exact:true}).waitFor();await bottom('complete');
   await p.locator('[data-message-id=gap-18]').hover();
   await p.locator('[data-message-id=gap-18]').getByRole('button',{name:'移入资料库',exact:true}).click();
   await p.locator('[data-message-id=gap-18]').waitFor({state:'detached'});await bottom('collect');
   async function remove(id){await p.locator(`[data-message-id=${id}]`).hover();await p.locator(`[data-message-id=${id}]`).getByTitle('删除',{exact:true}).click();await p.getByRole('dialog').getByRole('button',{name:'删除',exact:true}).click();await p.locator(`[data-message-id=${id}]`).waitFor({state:'detached'});}
   await remove('gap-17');await bottom('delete');
   await p.getByRole('button',{name:'资料库',exact:true}).click();await p.locator('[data-message-id=gap-18]').waitFor();await remove('gap-18');assert.equal(await p.locator('[data-message-id]').count(),0);
   await p.screenshot({path:path.join(out,`mutation-${platform||'web'}.png`)});assert.deepEqual(f.errors,[]);
  }finally{await f.ctx.close();}
 });
}
