import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import {ImagePlus} from 'lucide-react';
import {api,ScratchConflict,type SyncaMessage} from '../api/client';
import {acceptedDraft,remoteDraft,localScratchCopies,persistScratchDraft,mergeScratchContent,type ScratchDraft,type ScratchDocument} from '../utils/scratchpad';
import {MarkdownEditor,type MarkdownEditorHandle} from './MarkdownEditor';
import {Modal} from './Modal';
import './Scratchpad.css';

export function Scratchpad({account,searchText,searchNonce,active=true}:{account:string;searchText?:string;searchNonce?:number;active?:boolean}) {
 const {t,i18n}=useTranslation();const key=`synca:scratchpad:v1:${account}`;
 const writer=useRef(crypto.randomUUID());const session=useRef(localStorage.getItem('authToken'));
 const sameSession=()=>session.current===localStorage.getItem('authToken');
 const [draft,setDraft]=useState<ScratchDraft>(()=>{try{const recovered=localScratchCopies(localStorage,key)[0];const value=recovered??JSON.parse(localStorage.getItem(key)??'null');if(value&&typeof value.content==='string'&&Number.isInteger(value.revision))return recovered?{...value,adoptedDrafts:{...value.adoptedDrafts,[recovered.id]:recovered.created_at}}:value;}catch{}return{content:'',revision:0,dirty:false};});
 const localSaveFailed=useRef(false);const current=useRef(draft);const busy=useRef(false);const alive=useRef(true);const blocked=useRef(false);
 const [status,setStatus]=useState('scratch.local');const [error,setError]=useState('');const [remote,setRemote]=useState<ScratchDocument>();
 const [resolveOpen,setResolveOpen]=useState(false);const [uploading,setUploading]=useState(false);
 const editor=useRef<MarkdownEditorHandle>(null);const [headerHost,setHeaderHost]=useState<HTMLElement|null>(null);
 function persist(next:ScratchDraft){current.current=next;setDraft(next);try{persistScratchDraft(localStorage,key,writer.current,next);localSaveFailed.current=false;}catch{localSaveFailed.current=true;setError(t('scratch.local_error'));}}
 async function sync(){
  if(!sameSession()||busy.current||blocked.current||!alive.current||composing.current)return;busy.current=true;
  const snapshot={...current.current};
  try{
   if(snapshot.dirty){
    setStatus('scratch.saving');const result=await api.saveScratchpad(account,snapshot.content,snapshot.revision,crypto.randomUUID(),snapshot.preserveCurrent);
    if(!alive.current||!sameSession())return;
    persist({...acceptedDraft(current.current,snapshot.content,result),baseContent:result.content});
   }else{
    const result=await api.getScratchpad(account);if(!alive.current||!sameSession()||composing.current)return;
    persist(remoteDraft(current.current,result));
   }
   setStatus(current.current.dirty?(localSaveFailed.current?'scratch.local_error':'scratch.local'):'scratch.saved');if(!localSaveFailed.current)setError('');
  }catch(e){if(!alive.current||!sameSession())return;
   if(e instanceof ScratchConflict){
    const merged=mergeScratchContent(current.current.baseContent,current.current.content,e.current.content);
    if(merged!==null){persist({...current.current,content:merged,revision:e.current.revision,baseContent:e.current.content,dirty:true,preserveCurrent:true});setStatus('scratch.local');}
    else{blocked.current=true;setRemote(e.current);setResolveOpen(true);setStatus('scratch.conflict');}
   }else{setStatus(localSaveFailed.current?'scratch.local_error':'scratch.local');setError(t(localSaveFailed.current?'scratch.local_error':'scratch.offline'));}
  }finally{busy.current=false;}
 }
 const composing=useRef(false);
 const syncRef=useRef(sync);syncRef.current=sync;
 useEffect(()=>{
  alive.current=true;setHeaderHost(document.getElementById('scratch-header-tools'));
  if(current.current.dirty)persist(current.current);void syncRef.current();
  const timer=setInterval(()=>{if(!document.hidden)void syncRef.current();},5000);
  const wake=()=>{if(!document.hidden)void syncRef.current();};
  const storage=(event:StorageEvent)=>{if(!sameSession()){alive.current=false;return;}if(event.key===key&&!current.current.dirty)void syncRef.current();};
  window.addEventListener('synca:scratch-refresh',wake);window.addEventListener('online',wake);document.addEventListener('visibilitychange',wake);window.addEventListener('storage',storage);
  return()=>{alive.current=false;clearInterval(timer);window.removeEventListener('synca:scratch-refresh',wake);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);window.removeEventListener('storage',storage);};
 },[key]);
 useEffect(()=>{if(!draft.dirty)return;const timer=setTimeout(()=>void syncRef.current(),700);return()=>clearTimeout(timer);},[draft]);
 useEffect(()=>{if(active&&searchText&&!draft.dirty)editor.current?.focusMatch(searchText);},[active,searchText,searchNonce,draft.revision]);
 function edit(content:string){if(!sameSession())return;persist({...current.current,baseContent:current.current.dirty?current.current.baseContent:current.current.content,content,dirty:true});setStatus(localSaveFailed.current?'scratch.local_error':'scratch.local');}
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
   persist({...cloud,dirty:false});setRemote(undefined);setResolveOpen(false);blocked.current=false;setStatus('scratch.saved');
  }catch{setError(t('scratch.offline'));}finally{busy.current=false;}
 }
 function useLocal(){if(!remote||!sameSession())return;persist({...current.current,revision:remote.revision,baseContent:remote.content,dirty:true,preserveCurrent:true});setRemote(undefined);setResolveOpen(false);blocked.current=false;void syncRef.current();}
 const date=draft.updatedAt?new Date(draft.updatedAt):null;
 const savedTime=date&&!Number.isNaN(date.valueOf())?new Intl.DateTimeFormat(i18n.language,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(date):null;
 const header=<><span className="scratch-save-status" role="status" title={t(status)}>{savedTime&&<time dateTime={draft.updatedAt??undefined}>{savedTime}</time>}{status!=='scratch.saved'&&<span>{t(status)}</span>}</span><button type="button" className="header-btn" disabled={uploading} onClick={()=>editor.current?.chooseImages()} aria-label={t(uploading?'scratch.uploading':'scratch.image')} title={t('scratch.image')}><ImagePlus size={18}/></button></>;
 return <section className="scratchpad" aria-label={t('scratch.title')}>
  {headerHost?createPortal(header,headerHost):<header className="scratch-inline-header">{header}</header>}
  {remote&&<div className="scratch-notice" role="status">{t('scratch.concurrent_notice')} <button onClick={()=>setResolveOpen(true)}>{t('scratch.resolve')}</button></div>}
  {error&&<p className="scratch-notice" role="alert">{error}</p>}
  <MarkdownEditor disabled={!active} ref={editor} onCompositionChange={active=>{composing.current=active;}} value={draft.content} onChange={edit} onImages={upload} onError={()=>setError(t('scratch.editor_error'))} label={t('scratch.editor')} placeholder={t('scratch.placeholder')}/>
  {active&&resolveOpen&&remote&&<Modal title={t('scratch.concurrent_title')} message={t('scratch.concurrent_detail')} confirmText={t('scratch.use_local')} cancelText={t('scratch.keep_editing')} onConfirm={useLocal} onCancel={()=>setResolveOpen(false)} leadingActionText={t('scratch.use_cloud')} onLeadingAction={()=>void useCloud()} size="large"><div className="scratch-comparison"><section><h3>{t('scratch.this_device')}</h3><pre>{draft.content}</pre></section><section><h3>{t('scratch.other_device')}</h3><pre>{remote.content}</pre></section></div></Modal>}
 </section>;
}
