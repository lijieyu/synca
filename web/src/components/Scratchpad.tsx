import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import {ImagePlus,ArrowUp,ArrowDown,X} from 'lucide-react';
import {api,ScratchConflict,type SyncaMessage} from '../api/client';
import {acceptedDraft,remoteDraft,localScratchCopies,persistScratchDraft,CompositionGate,mergedConflictDraft,chooseCloudDraft,canSaveScratch,type ScratchDraft,type ScratchDocument} from '../utils/scratchpad';
import {MarkdownEditor,type MarkdownEditorHandle} from './MarkdownEditor';
import {Modal} from './Modal';
import './Scratchpad.css';

export function Scratchpad({account,searchText,searchNonce,active=true}:{account:string;searchText?:string;searchNonce?:number;active?:boolean}) {
 const {t,i18n}=useTranslation();const key=`synca:scratchpad:v1:${account}`;
 const writer=useRef(crypto.randomUUID());const session=useRef(localStorage.getItem('authToken'));
 const sameSession=()=>session.current===localStorage.getItem('authToken');
 const [draft,setDraft]=useState<ScratchDraft>(()=>{try{const recovered=localScratchCopies(localStorage,key)[0];const value=recovered??JSON.parse(localStorage.getItem(key)??'null');if(value&&typeof value.content==='string'&&Number.isInteger(value.revision))return recovered?{...value,adoptedDrafts:{...value.adoptedDrafts,[recovered.id]:recovered.created_at}}:value;}catch{}return{content:'',revision:0,dirty:false};});
 const localSaveFailed=useRef(false);const current=useRef(draft);const busy=useRef(false);const alive=useRef(true);const blocked=useRef(false);
 const [,setStatus]=useState('scratch.local');const [error,setError]=useState('');const [remote,setRemote]=useState<ScratchDocument>();
 const [resolveOpen,setResolveOpen]=useState(false);const [uploading,setUploading]=useState(false);
 const editor=useRef<MarkdownEditorHandle>(null);const [headerHost,setHeaderHost]=useState<HTMLElement|null>(null);const [timeHost,setTimeHost]=useState<HTMLElement|null>(null);
 const consumedSearch=useRef('');
 const [query,setQuery]=useState('');const [searchState,setSearchState]=useState({total:0,index:0});
 function persist(next:ScratchDraft){current.current=next;setDraft(next);try{persistScratchDraft(localStorage,key,writer.current,next);localSaveFailed.current=false;}catch{localSaveFailed.current=true;setError(t('scratch.local_error'));}}
 function conflict(value:ScratchDocument){
  if(composition.current.defer(value))return;
  const merged=mergedConflictDraft(current.current,value);
  if(merged){persist(merged);setStatus('scratch.local');}
  else{blocked.current=true;setRemote(value);setResolveOpen(true);setStatus('scratch.conflict');}
 }
 async function sync(){
  if(!sameSession()||busy.current||blocked.current||!alive.current||composition.current.active)return;
  if(current.current.dirty&&!canSaveScratch(current.current.content)){setStatus('scratch.too_long');setError(t('scratch.too_long_detail'));return;}
  busy.current=true;
  const snapshot={...current.current};
  try{
   if(snapshot.dirty){
    setStatus('scratch.saving');const result=await api.saveScratchpad(account,snapshot.content,snapshot.revision,crypto.randomUUID(),snapshot.preserveCurrent);
    if(!alive.current||!sameSession())return;
    persist({...acceptedDraft(current.current,snapshot.content,result),baseContent:result.content});
   }else{
    const result=await api.getScratchpad(account);if(!alive.current||!sameSession()||composition.current.active)return;
    persist(remoteDraft(current.current,result));
   }
   setStatus(current.current.dirty?(localSaveFailed.current?'scratch.local_error':'scratch.local'):'scratch.saved');if(!localSaveFailed.current)setError('');
  }catch(e){if(!alive.current||!sameSession())return;
   if(e instanceof ScratchConflict){
    conflict(e.current);
   }else{setStatus(localSaveFailed.current?'scratch.local_error':'scratch.local');setError(t(localSaveFailed.current?'scratch.local_error':'scratch.offline'));}
  }finally{busy.current=false;}
 }
 const composition=useRef(new CompositionGate<ScratchDocument>());
 const syncRef=useRef(sync);syncRef.current=sync;
 useEffect(()=>{
  alive.current=true;setHeaderHost(document.getElementById('scratch-header-tools'));setTimeHost(document.getElementById('scratch-header-time'));
  if(current.current.dirty)persist(current.current);void syncRef.current();
  const timer=setInterval(()=>{if(!document.hidden)void syncRef.current();},5000);
  const wake=()=>{if(!document.hidden)void syncRef.current();};
  const storage=(event:StorageEvent)=>{if(!sameSession()){alive.current=false;return;}if(event.key===key&&!current.current.dirty)void syncRef.current();};
  window.addEventListener('synca:scratch-refresh',wake);window.addEventListener('online',wake);document.addEventListener('visibilitychange',wake);window.addEventListener('storage',storage);
  return()=>{alive.current=false;clearInterval(timer);window.removeEventListener('synca:scratch-refresh',wake);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);window.removeEventListener('storage',storage);};
 },[key]);
 useEffect(()=>{if(!draft.dirty)return;const timer=setTimeout(()=>void syncRef.current(),700);return()=>clearTimeout(timer);},[draft]);
 useEffect(()=>{
  const request=JSON.stringify([searchText,searchNonce]);
  if(active&&searchText&&consumedSearch.current!==request&&!document.querySelector('[role="dialog"]')&&editor.current?.setSearch(searchText)){consumedSearch.current=request;setQuery(searchText);}
 },[active,searchText,searchNonce,draft.content]);
 function edit(content:string){if(!sameSession())return;persist({...current.current,baseContent:current.current.dirty?current.current.baseContent:current.current.content,content,dirty:true});setStatus(!canSaveScratch(content)?'scratch.too_long':localSaveFailed.current?'scratch.local_error':'scratch.local');setError(!canSaveScratch(content)?t('scratch.too_long_detail'):localSaveFailed.current?t('scratch.local_error'):'');}
 async function upload(files:File[]):Promise<SyncaMessage[]>{
  if(!sameSession()||uploading)return [];setUploading(true);setError('');const assets:SyncaMessage[]=[];
  try{for(const file of files){const asset=await api.uploadScratchImage(account,file);if(!alive.current||!sameSession())return [];assets.push(asset);}}
  catch{if(alive.current&&sameSession())setError(t('scratch.upload_error'));}
  finally{if(alive.current)setUploading(false);}
  return assets;
 }
 async function useCloud(){
  if(!sameSession()||!remote||busy.current)return;
  const local=current.current.content;busy.current=true;
  try{
   const cloud=await api.preserveScratchCopy(account,local);if(!alive.current||!sameSession())return;
   if(current.current.content!==local){setError(t('scratch.finish_current'));return;}
   persist(chooseCloudDraft(current.current,cloud));setRemote(undefined);setResolveOpen(false);blocked.current=false;setStatus('scratch.saved');
  }catch{setError(t('scratch.offline'));}finally{busy.current=false;}
 }
 function useLocal(){if(!remote||!sameSession())return;persist({...current.current,revision:remote.revision,baseContent:remote.content,dirty:true,preserveCurrent:true});setRemote(undefined);setResolveOpen(false);blocked.current=false;void syncRef.current();}
 const date=draft.updatedAt?new Date(draft.updatedAt):null;
 const savedTime=date&&!Number.isNaN(date.valueOf())?new Intl.DateTimeFormat(i18n.language,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(date):null;
 const timestamp=<span className="scratch-save-status" title={t('scratch.last_updated')}>{savedTime?<time dateTime={draft.updatedAt??undefined}>{savedTime}</time>:<span aria-hidden="true">—</span>}</span>;
 const header=<button type="button" className="header-btn" disabled={uploading} onClick={()=>editor.current?.chooseImages()} aria-label={t(uploading?'scratch.uploading':'scratch.image')} title={t('scratch.image')}><ImagePlus size={18}/></button>;
 return <section className="scratchpad" aria-label={t('scratch.title')}>
  {timeHost?createPortal(timestamp,timeHost):null}
  {headerHost?createPortal(header,headerHost):<header className="scratch-inline-header">{timestamp}{header}</header>}
  {remote&&<div className="scratch-notice" role="status">{t('scratch.concurrent_notice')} <button onClick={()=>setResolveOpen(true)}>{t('scratch.resolve')}</button></div>}
  {error&&<p className="scratch-notice" role="alert">{error}</p>}
  {query&&<div className="scratch-searchbar" role="region" aria-label={t('scratch.search_navigation')}>
   <span className="scratch-search-query" title={query}>{query}</span>
   <span className="scratch-search-count" aria-live="polite">{searchState.total?searchState.index+1:0}/{searchState.total}</span>
   <button type="button" disabled={!searchState.total} aria-label={t('scratch.search_previous')} title={t('scratch.search_previous')} onClick={()=>editor.current?.moveSearch(-1)}><ArrowUp size={16}/></button>
   <button type="button" disabled={!searchState.total} aria-label={t('scratch.search_next')} title={t('scratch.search_next')} onClick={()=>editor.current?.moveSearch(1)}><ArrowDown size={16}/></button>
   <button type="button" aria-label={t('scratch.search_close')} title={t('scratch.search_close')} onClick={()=>{editor.current?.clearSearch();setQuery('');}}><X size={16}/></button>
  </div>}
  <MarkdownEditor onSearchState={setSearchState} disabled={!active} ref={editor} onCompositionChange={active=>{if(active)composition.current.start();else{const pending=composition.current.finish();if(alive.current&&sameSession()&&pending)conflict(pending);void syncRef.current();}}} value={draft.content} onChange={edit} onImages={upload} onError={()=>setError(t('scratch.editor_error'))} label={t('scratch.editor')} placeholder={t('scratch.placeholder')}/>
  {active&&resolveOpen&&remote&&<Modal title={t('scratch.concurrent_title')} message={t('scratch.concurrent_detail')} confirmText={t('scratch.use_local')} cancelText={t('scratch.keep_editing')} onConfirm={useLocal} onCancel={()=>setResolveOpen(false)} leadingActionText={t('scratch.use_cloud')} onLeadingAction={()=>void useCloud()} size="large"><div className="scratch-comparison"><section><h3>{t('scratch.this_device')}</h3><pre>{draft.content}</pre></section><section><h3>{t('scratch.other_device')}</h3><pre>{remote.content}</pre></section></div></Modal>}
 </section>;
}
