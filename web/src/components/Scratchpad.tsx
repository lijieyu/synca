import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import {CaseSensitive,ImagePlus,ArrowUp,ArrowDown,X,AlertCircle} from 'lucide-react';
import {api,ScratchConflict,SessionExpiredError,type SyncaMessage} from '../api/client';
import {acceptedDraft,remoteDraft,localScratchCopies,persistScratchDraft,CompositionGate,mergedConflictDraft,chooseCloudDraft,canSaveScratch,type ScratchDraft,type ScratchDocument} from '../utils/scratchpad';
import {MarkdownEditor,type MarkdownEditorHandle} from './MarkdownEditor';
import {Modal} from './Modal';
import {Toast} from './Toast';
import {ScratchSyncCoordinator,ScratchFailureWindow,editedScratchDraft,type ScratchSyncFeedback} from '../utils/scratchSync';
import './Scratchpad.css';

const toolbarKey='synca:preferences:scratch-format-expanded';

export function Scratchpad({account,searchText,searchNonce,active=true,focusRequest=0}:{account:string;focusRequest?:number;searchText?:string;searchNonce?:number;active?:boolean}) {
 const {t,i18n}=useTranslation();const key=`synca:scratchpad:v1:${account}`;
 const writer=useRef(crypto.randomUUID());const session=useRef(localStorage.getItem('authToken'));
 const sameSession=()=>session.current===localStorage.getItem('authToken');
 const [draft,setDraft]=useState<ScratchDraft>(()=>{try{const recovered=localScratchCopies(localStorage,key)[0];const value=recovered??JSON.parse(localStorage.getItem(key)??'null');if(value&&typeof value.content==='string'&&Number.isInteger(value.revision))return recovered?{...value,adoptedDrafts:{...value.adoptedDrafts,[recovered.id]:recovered.created_at}}:value;}catch{}return{content:'',revision:0,dirty:false};});
 const localSaveFailed=useRef(false);const current=useRef(draft);const busy=useRef(false);const alive=useRef(true);const blocked=useRef(false);
 const [error,setError]=useState('');const [networkWarning,setNetworkWarning]=useState(false);
 const [toast,setToast]=useState<{message:string;variant:'success'|'error'}>();
 const activeRef=useRef(active);activeRef.current=active;
 const grace=useRef(new ScratchFailureWindow());const [remote,setRemote]=useState<ScratchDocument>();
 const [resolveOpen,setResolveOpen]=useState(false);const [uploading,setUploading]=useState(false);const uploadingRef=useRef(false);
 const editor=useRef<MarkdownEditorHandle>(null);const [headerHost,setHeaderHost]=useState<HTMLElement|null>(null);const [timeHost,setTimeHost]=useState<HTMLElement|null>(null);
 const consumedSearch=useRef('');
 const [query,setQuery]=useState('');const [searchState,setSearchState]=useState({total:0,index:0});
 function persist(next:ScratchDraft){current.current=next;setDraft(next);try{persistScratchDraft(localStorage,key,writer.current,next);localSaveFailed.current=false;}catch{localSaveFailed.current=true;setError('scratch.local_error');}}
 function conflict(value:ScratchDocument){
  if(composition.current.defer(value))return;
  const merged=mergedConflictDraft(current.current,value);
  if(merged){persist(merged);return true;}
  blocked.current=true;setRemote(value);setResolveOpen(true);return false;
 }
 const composition=useRef(new CompositionGate<ScratchDocument>());
 const coordinator=useRef<ScratchSyncCoordinator|null>(null);
 if(!coordinator.current)coordinator.current=new ScratchSyncCoordinator({
  state:()=>({draft:current.current,active:activeRef.current,visible:!document.hidden,composing:composition.current.active||uploadingRef.current,blocked:blocked.current||busy.current,valid:alive.current&&sameSession(),localSaved:!localSaveFailed.current}),
  version:()=>api.getScratchpadVersion(account),read:()=>api.getScratchpad(account),
  save:async snapshot=>{
   if(!canSaveScratch(snapshot.content))throw new ScratchSaveBlocked('scratch.too_long_detail');
   return api.saveScratchpad(account,snapshot.content,snapshot.revision,crypto.randomUUID(),snapshot.preserveCurrent);
  },
  accept:(sent,result)=>persist({...acceptedDraft(current.current,sent,result),baseContent:result.content}),
  receive:result=>persist(remoteDraft(current.current,result)),
  failure:e=>{
   if(e instanceof ScratchConflict)return conflict(e.current)===true;
   if(e instanceof ScratchSaveBlocked){setError(e.message);return false;}
   if(e instanceof SessionExpiredError){setError('scratch.session_expired');return false;}
   grace.current.fail(Date.now());setNetworkWarning(grace.current.visible(Date.now()));return false;
  },
  success:()=>{grace.current.recover();setNetworkWarning(false);if(!localSaveFailed.current)setError(previous=>['scratch.local_error','scratch.too_long_detail'].includes(previous)?'':previous);},
  feedback:(result:ScratchSyncFeedback)=>{
   if(!activeRef.current)return;
   const message={saved:'scratch.manual_saved',latest:'scratch.manual_latest',failed:'scratch.manual_failed','local-error':'scratch.local_error',conflict:'scratch.concurrent_notice'}[result];
   setToast({message,variant:result==='saved'||result==='latest'?'success':'error'});
  },
 });
 const sync=(manual=false)=>{if(localSaveFailed.current&&sameSession())persist(current.current);return coordinator.current!.request(manual);};
 const syncRef=useRef(sync);syncRef.current=sync;
 useEffect(()=>{
  alive.current=true;setFormatHost(document.getElementById('scratch-header-formats'));setHeaderHost(document.getElementById('scratch-header-tools'));setTimeHost(document.getElementById('scratch-header-time'));
  if(current.current.dirty)persist(current.current);void syncRef.current();
  const timer=setInterval(()=>{setNetworkWarning(grace.current.visible(Date.now()));void syncRef.current();},5000);
  const wake=()=>{void syncRef.current();};
  const refresh=()=>{if(activeRef.current)void syncRef.current(true);};
  const storage=(event:StorageEvent)=>{if(!sameSession()){setError('scratch.session_expired');return;}if(event.key===key&&!current.current.dirty)void syncRef.current();};
  const shortcut=(event:KeyboardEvent)=>{
   if(!activeRef.current||document.hidden||!(event.metaKey||event.ctrlKey)||event.altKey||event.shiftKey||event.key.toLowerCase()!=='s'||document.querySelector('[role="dialog"],.settings-veil'))return;
   // A recognized save chord must not open Save Page; the coordinator waits for compositionend.
   event.preventDefault();if(!sameSession()){setError('scratch.session_expired');return;}void syncRef.current(true);
  };
  window.addEventListener('synca:scratch-refresh',refresh);window.addEventListener('online',wake);document.addEventListener('visibilitychange',wake);window.addEventListener('storage',storage);window.addEventListener('keydown',shortcut);
  return()=>{alive.current=false;clearInterval(timer);window.removeEventListener('synca:scratch-refresh',refresh);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);window.removeEventListener('storage',storage);window.removeEventListener('keydown',shortcut);};
 },[key]);
 useEffect(()=>{if(active)void syncRef.current();else setToast(undefined);},[active]);
 useEffect(()=>{if(!uploading)void syncRef.current();},[uploading]);
 useEffect(()=>{if(!draft.dirty)return;const timer=setTimeout(()=>void syncRef.current(),700);return()=>clearTimeout(timer);},[draft]);
 useEffect(()=>{
  if(!draft.dirty&&!uploading)return;
  return api.retainEditingDraft(()=>setError('scratch.session_expired'));
 },[draft.dirty,uploading]);
 useEffect(()=>{
  if(!draft.dirty)return;
  const preserve=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',preserve);return()=>window.removeEventListener('beforeunload',preserve);
 },[draft.dirty]);
 useEffect(()=>{
  const request=JSON.stringify([searchText,searchNonce]);
  if(active&&searchText&&consumedSearch.current!==request&&!document.querySelector('[role="dialog"]')&&editor.current?.setSearch(searchText)){consumedSearch.current=request;setQuery(searchText);}
 },[active,searchText,searchNonce,draft.content]);
 function edit(content:string){if(!sameSession()||content===current.current.content)return;persist(editedScratchDraft(current.current,content));setError(!canSaveScratch(content)?'scratch.too_long_detail':localSaveFailed.current?'scratch.local_error':'');}
 async function upload(files:File[]):Promise<SyncaMessage[]>{
  if(!sameSession()||uploadingRef.current)return [];uploadingRef.current=true;setUploading(true);setError('');const assets:SyncaMessage[]=[];
  try{for(const file of files){const asset=await api.uploadScratchImage(account,file);if(!alive.current||!sameSession())return [];assets.push(asset);}}
  catch{if(alive.current&&sameSession())setError('scratch.upload_error');}
  finally{uploadingRef.current=false;if(alive.current)setUploading(false);}
  return assets;
 }
 async function useCloud(){
  if(!sameSession()||!remote||busy.current||coordinator.current?.busy)return;
  const local=current.current.content;busy.current=true;
  try{
   const cloud=await api.preserveScratchCopy(account,local);if(!alive.current||!sameSession())return;
   if(current.current.content!==local){setError('scratch.finish_current');return;}
   persist(chooseCloudDraft(current.current,cloud));setRemote(undefined);setResolveOpen(false);blocked.current=false;grace.current.recover();setNetworkWarning(false);if(!localSaveFailed.current)setError('');
  }catch(e){if(alive.current){setError(e instanceof SessionExpiredError?'scratch.session_expired':localSaveFailed.current?'scratch.local_error':'scratch.offline');}}finally{busy.current=false;}
 }
 function useLocal(){if(!remote||!sameSession())return;persist({...current.current,revision:remote.revision,baseContent:remote.content,dirty:true,preserveCurrent:true});setRemote(undefined);setResolveOpen(false);blocked.current=false;void syncRef.current(true);}
 const date=draft.updatedAt?new Date(draft.updatedAt):null;
 const savedTime=date&&!Number.isNaN(date.valueOf())?new Intl.DateTimeFormat(i18n.language,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(date):null;
 const timestamp=<span className="scratch-save-status" title={t('scratch.last_updated')}>{savedTime?<time dateTime={draft.updatedAt??undefined}>{savedTime}</time>:<span aria-hidden="true">—</span>}<span className="scratch-sync-warning" data-visible={networkWarning&&!error} role={networkWarning&&!error?'status':undefined} aria-hidden={!networkWarning||Boolean(error)} title={t('scratch.offline')} aria-label={t('scratch.offline')}><AlertCircle size={13}/><span>{t('scratch.sync_delayed')}</span></span></span>;
 const [formatHost,setFormatHost]=useState<HTMLElement|null>(null);
 const [showFormats,setShowFormats]=useState(()=>{
  try{return localStorage.getItem(toolbarKey)!=='false';}catch{return true;}
 });
 function toggleFormats(){
  const expanded=!showFormats;
  setShowFormats(expanded);
  try{localStorage.setItem(toolbarKey,String(expanded));}catch{/* Keep the in-memory choice when storage is unavailable. */}
 }
 const header=<><button type="button" className="header-btn scratch-format-toggle" aria-pressed={showFormats} title={t('format.tools')} aria-label={t('format.tools')} onMouseDown={e=>e.preventDefault()} onClick={toggleFormats}><CaseSensitive size={20}/></button><button type="button" className="header-btn" disabled={uploading} onClick={()=>editor.current?.chooseImages()} aria-label={t(uploading?'scratch.uploading':'scratch.image')} title={t('scratch.image')}><ImagePlus size={18}/></button></>;
 return <section className="scratchpad" aria-label={t('scratch.title')}>
  {timeHost?createPortal(timestamp,timeHost):null}
  {headerHost?createPortal(header,headerHost):<header className="scratch-inline-header">{timestamp}{header}</header>}
  {remote&&<div className="scratch-notice" role="status">{t('scratch.concurrent_notice')} <button onClick={()=>setResolveOpen(true)}>{t('scratch.resolve')}</button></div>}
  {error&&<p className="scratch-notice" role="alert">{t(error)}</p>}
  {query&&<div className="scratch-searchbar" role="region" aria-label={t('scratch.search_navigation')}>
   <span className="scratch-search-query" title={query}>{query}</span>
   <span className="scratch-search-count" aria-live="polite">{searchState.total?searchState.index+1:0}/{searchState.total}</span>
   <button type="button" disabled={!searchState.total} aria-label={t('scratch.search_previous')} title={t('scratch.search_previous')} onClick={()=>editor.current?.moveSearch(-1)}><ArrowUp size={16}/></button>
   <button type="button" disabled={!searchState.total} aria-label={t('scratch.search_next')} title={t('scratch.search_next')} onClick={()=>editor.current?.moveSearch(1)}><ArrowDown size={16}/></button>
   <button type="button" aria-label={t('scratch.search_close')} title={t('scratch.search_close')} onClick={()=>{editor.current?.clearSearch();setQuery('');}}><X size={16}/></button>
  </div>}
  <div className="scratch-content">
   <MarkdownEditor formatHost={active&&showFormats?formatHost:null} showStatistics focusRequest={focusRequest} onSearchState={setSearchState} disabled={!active||!sameSession()} ref={editor} onCompositionChange={active=>{if(active)composition.current.start();else{const pending=composition.current.finish();if(alive.current&&sameSession()&&pending)conflict(pending);void syncRef.current();}}} value={draft.content} onChange={edit} onImages={upload} onError={()=>setError('scratch.editor_error')} label={t('scratch.editor')} placeholder={t('scratch.placeholder')}/></div>
  {active&&toast&&<Toast message={t(toast.message)} visible onClose={()=>setToast(undefined)} variant={toast.variant}
   duration={toast.message==='scratch.local_error'||toast.message==='scratch.concurrent_notice'?5000:undefined}/>}
  {active&&resolveOpen&&remote&&<Modal title={t('scratch.concurrent_title')} message={t('scratch.concurrent_detail')} confirmText={t('scratch.use_local')} cancelText={t('scratch.keep_editing')} onConfirm={useLocal} onCancel={()=>setResolveOpen(false)} leadingActionText={t('scratch.use_cloud')} onLeadingAction={()=>void useCloud()} size="large"><div className="scratch-comparison"><section><h3>{t('scratch.this_device')}</h3><pre>{draft.content}</pre></section><section><h3>{t('scratch.other_device')}</h3><pre>{remote.content}</pre></section></div></Modal>}
 </section>;
}

class ScratchSaveBlocked extends Error {}
