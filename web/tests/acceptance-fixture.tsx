// Real application surfaces with synthetic account data; no production API access.
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {AuthProvider} from '../src/contexts/AuthContext';
import {SettingsFrame} from '../src/components/SettingsPanel';
import {MessageListView} from '../src/components/MessageListView';
import {api,ScratchConflict,type SyncaMessage} from '../src/api/client';
import {applyAppearance} from '../src/preferences';
import '../src/i18n';
import '../src/index.css';import '../src/calm.css';import '../src/focus.css';import '../src/DesktopDesign.css';
const imageRows=new URLSearchParams(location.search).has('imageRows');
const rowIds=Array.from({length:6},(_,i)=>`${String(i+1).padStart(8,'0')}-1111-4111-8111-111111111111`);
const account=imageRows?'acceptance-image-rows':'acceptance-editor-r3',stamp='2026-11-29T00:00:00.000Z',a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
localStorage.setItem('authToken','synthetic-account-only');localStorage.setItem('userId',account);localStorage.setItem('userEmail','preview@example.invalid');localStorage.setItem('synca.language','zh-Hans');
applyAppearance(new URLSearchParams(location.search).get('dark')?'dark':'light');
const neutralContent=new URLSearchParams(location.search).has('neutralContent');
const neutralSample='## 项目配置\n\n行内示例：`demo-value`，保持清晰可读。\n\n```text\nSYNCA_ENV=demo\nSYNC_INTERVAL=60\n```\n\n| 项目 | 状态 |\n| --- | --- |\n| 多端同步 | 已启用 |\n| 本地缓存 | 已启用 |';
const source=neutralContent?neutralSample:imageRows?'## 图片排版与拖动验收\n\n'+rowIds.map((id,i)=>`![上架图 ${i+1}](synca-image:${id})`).join(' ')+'\n\n拖动图片到行首、行尾或上下空白处。':`## 随时打开，接着写\n\n这是一页长期保留的便笺。**重点内容**、清单和图片可以写在一起。\n\n- [x] 统一记录与便笺的 Markdown 样式\n- [ ] 验证多端自动保存与同步\n\n![图片一](synca-image:${a}) ![图片二](synca-image:${b})\n\n### 本周想法\n\n记录灵感，整理资料。按下回车继续书写，不需要切换预览。\n\n| 项目 | 进度 |\n| --- | --- |\n| 资料库 | 界面验收 |\n| 便笺 | 图文编辑 |`;
let cloud=JSON.parse(localStorage.getItem('fixture.r3.cloud:'+account)??'null')??{content:source,revision:1,updatedAt:stamp};
const record=(id:string,text:string,n=0):SyncaMessage=>({id,type:'text',sourceDevice:'Web',textContent:text,imagePath:null,imageUrl:null,filePath:null,fileUrl:null,fileName:null,fileSize:null,fileMimeType:null,categoryId:'work',categoryName:'Work',categoryColor:'blue',categoryIsDefault:false,isCleared:false,isDeleted:false,createdAt:new Date(Date.parse(stamp)+n*60000).toISOString(),updatedAt:stamp});
let records=[...Array.from({length:15},(_,n)=>record('record-'+n,n===14?'## 今天的进展\n\n右键管理记录，发送后自动定位到最新内容。\n\n'+Array.from({length:16},(_,i)=>'### 验收段落 '+(i+1)+'\n\n布局计算结束后仍然到最底。').join('\n\n'):'验收记录 '+(n+1),n)),{...record('library',neutralContent?neutralSample:'长期保存的项目资料',17),collectedAt:stamp}];
const categories=[{id:'default',name:'默认',color:'slate',isDefault:true},{id:'work',name:'Work',color:'sky',isDefault:false},{id:'ideas',name:'Ideas',color:'violet',isDefault:false}].map((c,i)=>({...c,userId:account,sortOrder:i,createdAt:stamp,updatedAt:stamp}));
api.getMyProfile=async()=>{const free=new URLSearchParams(location.search).get('plan')==='free';const delay=Number(new URLSearchParams(location.search).get('profileDelay'))||0;if(delay)await new Promise(resolve=>setTimeout(resolve,delay));return ({userId:account,email:'preview@example.invalid',isAdmin:false,accessStatus:{plan:free?'free':'unlimited',isUnlimited:!free,isTrial:false,daysLeft:null,todayUsed:1,todayLimit:free?20:null}}) as Awaited<ReturnType<typeof api.getMyProfile>>;};
if(new URLSearchParams(location.search).has('agenda')){
  let range: Awaited<ReturnType<typeof api.schedule>>['range']='today';
  const today='2026-12-17',tomorrow='2026-12-18';
  let scheduleBadge:boolean|undefined;
  let friday=false,china=true,smart=new URLSearchParams(location.search).has('previouslySmart');
  api.schedule=async patch=>{
    scheduleBadge=patch?.scheduleBadge??scheduleBadge??patch?.inheritScheduleBadge;
    friday=patch?.friday??friday;china=patch?.china??china;smart=patch?.smart??smart;
    range=patch?.range??range;
    return {today,tomorrow,range,scheduleBadge,smart,friday,china,zone:'Asia/Shanghai',
      shortcuts:[today,tomorrow,'2026-12-21'],bounds:{today:['',today],tomorrow:[tomorrow,tomorrow],week:['',new URLSearchParams(location.search).has('weekEndsToday') ? today : '2026-12-20'],month:['','2026-12-31'],nextWeek:['2026-12-21','2026-12-27'],overdue:['',today],all:['','9999-12-31']}};
  };
  records[0].deadline='2026-12-16T18:00';records[1].deadline=today;records[2].deadline=tomorrow;
  records[3].deadline=today;records[3].isCleared=true;records.at(-1)!.deadline=today;
  if (new URLSearchParams(location.search).has('agendaLong')) {
    range = 'all';
    for (let i = 0; i < 40; i++) {
      records.push({...record('future-' + i, '稍后的事项 ' + i, i), deadline: '2026-12-23'});
    }
  }
  api.setDeadline=async(m,deadline)=>{const row={...m,deadline,updatedAt:new Date().toISOString()};records=records.map(x=>x.id===m.id?row:x);return row;};
}else api.schedule=async()=>{throw Error('legacy server')};
api.listMessages=api.listMessageChanges=async()=>({messages:[...records]});
api.listMessageCategories=async()=>({categories}) as Awaited<ReturnType<typeof api.listMessageCategories>>;
api.getSyncState=async()=>({messages:String(records.length),categories:'1',access:'1',latestMessage:records.at(-1)?.updatedAt,count:records.length}) as Awaited<ReturnType<typeof api.getSyncState>>;
api.getScratchpadVersion=async()=>({revision:cloud.revision,updatedAt:cloud.updatedAt});
api.getScratchpad=async()=>({...cloud});
api.saveScratchpad=async(_account,content,revision)=>{await new Promise(r=>setTimeout(r,500));if(revision!==cloud.revision)throw new ScratchConflict({...cloud});cloud={content,revision:revision+1,updatedAt:new Date().toISOString()};localStorage.setItem('fixture.r3.cloud:'+account,JSON.stringify(cloud));return {...cloud};};
api.preserveScratchCopy=async()=>({...cloud});api.getScratchCopies=async()=>({conflicts:[]});api.getScratchCopyIndex=async()=>({copies:[]});
const image=(id:string)=>({...record(id,''),type:'image' as const,imageUrl:'/api/media/fixture-'+id});
api.getScratchImages=async()=>({images:[a,b,...imageIds].map(image)});if(!imageRows)api.markdownImageAsset=async(_account,id)=>image(id);
api.uploadScratchImage=async(_account,file)=>({...image(crypto.randomUUID()),fileName:file.name});
const fixtureImageBlob=async(url:string)=>new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${imageRows?300:600}" height="${imageRows?650:360}"><rect width="${imageRows?300:600}" height="${imageRows?650:360}" rx="18" fill="${url.includes(a)?'#dfebee':'#f0e6d9'}"/><text x="20" y="50" font-size="28" fill="#333">${url.split('/').at(-1)?.slice(0,8)}</text><circle cx="300" cy="150" r="70" fill="${url.includes(a)?'#7da2ae':'#c3a888'}"/><path d="M80 310L210 190L330 300L450 170L560 310" fill="${url.includes(a)?'#a5c4cb':'#d9c6ac'}"/></svg>`],{type:'image/svg+xml'});
if(!imageRows)api.getProtectedFileBlob=fixtureImageBlob;
api.sendTextMessage=async(text,categoryId,isCollected,_token,due)=>{await new Promise(r=>setTimeout(r,new URLSearchParams(location.search).has('agendaLong') ? 60 : 1500));const row={...record(crypto.randomUUID(),text,records.length),deadline:due?.deadline,categoryId:categoryId??'default',collectedAt:isCollected?new Date().toISOString():null};records.push(row);return row;};
api.collectMessage=async(id)=>{records=records.map(r=>r.id===id?{...r,collectedAt:new Date().toISOString()}:r);return records.find(r=>r.id===id)!;};
api.deleteMessage=async(id)=>{records=records.filter(r=>r.id!==id);};
api.updateMessageText=async(id,text)=>{records=records.map(r=>r.id===id?{...r,textContent:text,updatedAt:new Date().toISOString()}:r);return records.find(r=>r.id===id)!;};
const imageIds=Array.from({length:imageRows?8:12},(_,i)=>`${String(i+1).padStart(8,'0')}-1111-4111-8111-111111111111`);
const suffix=(ids:string[])=>ids.map(id=>`![](synca-image:${id})`).join(' ');
records.push({...record('pure-images',suffix(imageIds),20),composedImageIds:imageIds},
 {...record('mixed-images','图文记录：可以编辑图片、逐张复制。\n\n'+suffix([a,b]),21),composedImageIds:[a,b]},
 {...record('long-caption',Array.from({length:24},(_,n)=>`第 ${n+1} 段：较长的说明应单独折叠，首排图片仍完整展示。`).join('\n\n')+'\n\n'+suffix([a,b]),22),composedImageIds:[a,b]});
api.updateMessageComposition=async(id,text,order,_files,_revision,_mutation,_owner,deadline)=>{
 await new Promise(r=>setTimeout(r,600));const ids=order.map(key=>key.startsWith('new:')?crypto.randomUUID():key);
 records=records.map(r=>r.id===id?{...r,...(deadline===undefined?{}:{deadline}),textContent:ids.length?(text.trim()?text+'\n\n':'')+suffix(ids):text,composedImageIds:ids,updatedAt:new Date().toISOString()}:r);return records.find(r=>r.id===id)!;
};
api.sendComposedMessage=async(text,images,_upload,categoryId,options)=>{
 for(let i=0;i<=10;i++){await new Promise(r=>setTimeout(r,200));if(options.signal?.aborted)throw new DOMException('Cancelled','AbortError');options.onProgress?.(i/10);}
 await new Promise(r=>setTimeout(r,1000));const ids=images.map(()=>crypto.randomUUID());const row={...record(crypto.randomUUID(),(text.trim()?text+'\n\n':'')+suffix(ids),records.length+30),composedImageIds:ids,categoryId:categoryId??'default',collectedAt:options.isCollected?stamp:null};records.push(row);return row;
};
api.updateMessageCategoryAssignment=async(id,categoryId)=>{records=records.map(r=>r.id===id?{...r,categoryId}:r);return records.find(r=>r.id===id)!;};
const originalFetch=window.fetch.bind(window);
let imageDownloads=0;const failedImages=new Set<string>();
const downloadCounter=document.createElement('output');downloadCounter.setAttribute('aria-label','验收图片下载次数');downloadCounter.style.cssText='position:fixed;right:8px;bottom:8px;font-size:11px;z-index:3000';if(imageRows)document.body.appendChild(downloadCounter);
window.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
 if(url.pathname.startsWith('/api/media/fixture-')){
  downloadCounter.textContent=`图片请求：${++imageDownloads}`;
  const delay=Number(new URLSearchParams(location.search).get('imageDelay'))||0;
  if(delay)await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,delay);init?.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'));},{once:true});});
  if(new URLSearchParams(location.search).has('imageFailOnce')&&!failedImages.has(url.pathname)){failedImages.add(url.pathname);return new Response('invalid image bytes',{headers:{'content-type':'image/png'}});}
  return new Response(await fixtureImageBlob(url.pathname),{headers:{'content-type':'image/svg+xml'}});
 }
 if(url.pathname==='/sync/events')return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(': fixture\n\n'));init?.signal?.addEventListener('abort',()=>controller.close(),{once:true});}}),{headers:{'content-type':'text/event-stream'}});
 if(url.origin!==location.origin)throw new Error('External requests disabled in fixture');
 return originalFetch(input,init);
};
if (new URLSearchParams(location.search).has('feedSections')) {
  categories[1].name = '工作';
  categories[2].name = '生活';
  records = [
    {...record('reference', '### 关于目标设定\n\n- 设定有挑战性的目标，不超过三个。'), collectedAt: stamp},
    {...record('finished', '和设计师确认首页方案', 1), isCleared: true},
    record('meeting', '整理周五例会的讨论提纲', 2),
    record('demo', '准备下周的产品演示', 3),
    {...record('shopping', '去花市取花', 4), categoryId:'ideas', categoryName:'生活'},
  ].map(r => r.categoryId === 'work' ? {...r, categoryName:'工作'} : r);
  api.setMessageCompletion = async (id, isCleared) => {
    records = records.map(r => r.id === id ? {...r, isCleared, updatedAt:new Date().toISOString()} : r);
    return records.find(r => r.id === id)!;
  };
}
createRoot(document.getElementById('root')!).render(<StrictMode><AuthProvider><MemoryRouter><SettingsFrame><MessageListView/></SettingsFrame></MemoryRouter></AuthProvider></StrictMode>);
