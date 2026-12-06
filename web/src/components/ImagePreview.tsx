import {useEffect,useRef,useState} from 'react';
import {Check,Copy,ChevronLeft,ChevronRight,Download,Minus,Plus,RotateCcw,X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {api,StorageError} from '../api/client';
import type {PreviewImage} from '../utils/imagePreview';
import {loadPreviewImage} from '../utils/imagePreviewResource';
import {copyProtectedImage} from '../utils/clipboard';
import './ImagePreview.css';


export function ImagePreview({images,initialIndex,token,onClose}:{images:PreviewImage[];initialIndex:number;token:string;onClose:()=>void}){
 const {t}=useTranslation();
 const [index,setIndex]=useState(initialIndex),[source,setSource]=useState<string>(),[error,setError]=useState<string>(),[retry,setRetry]=useState(0);
 const [scale,setScale]=useState(1),[pan,setPan]=useState({x:0,y:0}),[downloading,setDownloading]=useState(false);
 const [copying,setCopying]=useState(false),[copied,setCopied]=useState(false),[copyError,setCopyError]=useState(false);
 useEffect(()=>{setCopied(false);setCopyError(false);},[index]);
 useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),2000);return()=>clearTimeout(timer);},[copied]);
 const copy=async()=>{if(copying)return;setCopying(true);setCopyError(false);try{await copyProtectedImage(image.url,image.expiresAt,token);setCopied(true);}catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setCopyError(true);}finally{setCopying(false);}};
 const dialog=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null),downloadRequest=useRef<AbortController|null>(null),closeButton=useRef<HTMLButtonElement>(null);
 const drag=useRef<{id:number;x:number;y:number;panX:number;panY:number}|null>(null);
 const image=images[index];
 const reset=()=>{setScale(1);setPan({x:0,y:0});};
 const navigate=(step:number)=>{const next=Math.max(0,Math.min(images.length-1,index+step));if(next===index)return;setSource(undefined);setError(undefined);reset();drag.current=null;setIndex(next);};
 const zoom=(step:number)=>setScale(value=>{const next=Math.max(1,Math.min(5,value+step));if(next===1)setPan({x:0,y:0});return next;});
 useEffect(()=>{closeButton.current?.focus({preventScroll:true});return()=>{downloadRequest.current?.abort();};},[]);
 useEffect(()=>{
  const element=stage.current;if(!element)return;
  const wheel=(event:WheelEvent)=>{if(!event.ctrlKey&&!event.metaKey)return;event.preventDefault();setScale(value=>{const next=Math.max(1,Math.min(5,value+(event.deltaY<0?.25:-.25)));if(next===1)setPan({x:0,y:0});return next;});};
  element.addEventListener('wheel',wheel,{passive:false});return()=>element.removeEventListener('wheel',wheel);
 },[]);
 useEffect(()=>{
  const check=()=>{if(token!==localStorage.getItem('authToken'))onClose();};
  window.addEventListener('storage',check);window.addEventListener('focus',check);window.addEventListener('synca-session-reset',onClose);
  return()=>{window.removeEventListener('storage',check);window.removeEventListener('focus',check);window.removeEventListener('synca-session-reset',onClose);};
 },[token,onClose]);
 useEffect(()=>{
  const controller=new AbortController();let ownedURL:string|undefined;
  const remaining=image.expiresAt?Date.parse(image.expiresAt)-Date.now():Infinity;
  const expiryTimer=Number.isFinite(remaining)&&remaining<2147483647?window.setTimeout(()=>{controller.abort();if(ownedURL){URL.revokeObjectURL(ownedURL);ownedURL=undefined;}setSource(undefined);setError('storage.expired');},Math.max(0,remaining)):undefined;
  setSource(undefined);setError(undefined);setScale(1);setPan({x:0,y:0});
  void loadPreviewImage(()=>api.getProtectedFileBlob(image.url,{signal:controller.signal,expiresAt:image.expiresAt,cacheImage:true}),controller.signal,()=>token===localStorage.getItem('authToken')).then(url=>{if(controller.signal.aborted||token!==localStorage.getItem('authToken')){URL.revokeObjectURL(url);return;}ownedURL=url;setSource(url);}).catch(error=>{
   if(controller.signal.aborted)return;
   if(token!==localStorage.getItem('authToken')){onClose();return;}
   setError(error instanceof StorageError&&error.code==='attachment_expired'?'storage.expired':'message_bubble.load_failed_retry');
  });
  return()=>{controller.abort();window.clearTimeout(expiryTimer);if(ownedURL)URL.revokeObjectURL(ownedURL);};
 },[image,token,retry,onClose]);
 const download=async()=>{
  if(downloading)return;setDownloading(true);const controller=new AbortController();downloadRequest.current=controller;
  try{
   if(token!==localStorage.getItem('authToken'))return;
   if(window.syncaDesktop?.nativeAttachmentSave && window.syncaDesktop.attachmentAction){
    await window.syncaDesktop.attachmentAction('save',{url:image.url,name:image.name||'image',kind:'image',expiresAt:image.expiresAt||undefined});
    return;
   }
   const blob=await api.getProtectedFileBlob(image.url,{signal:controller.signal,expiresAt:image.expiresAt,cacheImage:true});
   if(controller.signal.aborted||token!==localStorage.getItem('authToken'))return;
   const {saveDownload}=await import('../utils/downloads');
   if(!controller.signal.aborted&&token===localStorage.getItem('authToken'))await saveDownload(blob,image.name||'image');
  }catch{if(controller.signal.aborted)return;if(token!==localStorage.getItem('authToken'))onClose();else setError('storage.action_failed');}finally{if(!controller.signal.aborted)setDownloading(false);}
 };
 return <div ref={dialog} className="image-preview" role="dialog" aria-modal="true" aria-label={t('image_preview.title','Image viewer')} onKeyDown={event=>{
  if(event.key==='ArrowLeft'){event.preventDefault();navigate(-1);}
  else if(event.key==='ArrowRight'){event.preventDefault();navigate(1);}
  else if(event.key==='+'||event.key==='='){event.preventDefault();zoom(.5);}
  else if(event.key==='-'){event.preventDefault();zoom(-.5);}
  else if(event.key==='Tab'){
   const buttons=[...dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]],first=buttons[0],last=buttons.at(-1);
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
 }}>
  <div className="image-preview-toolbar">
   <span className="image-preview-count" aria-live="polite">{index+1} / {images.length}</span>
   <button type="button" disabled={!source||scale<=1} onClick={()=>zoom(-.5)} aria-label={t('image_preview.zoom_out','Zoom out')}><Minus size={20}/></button>
   <button type="button" disabled={!source} onClick={reset} aria-label={t('image_preview.reset','Fit image')}><RotateCcw size={18}/><span>{Math.round(scale*100)}%</span></button>
   <button type="button" disabled={!source||scale>=5} onClick={()=>zoom(.5)} aria-label={t('image_preview.zoom_in','Zoom in')}><Plus size={20}/></button>
   <button type="button" disabled={!source||downloading} onClick={()=>void download()} aria-label={t('image_preview.download','Download image')}><Download size={20}/></button>
   <button type="button" disabled={!source||copying} onClick={()=>void copy()} aria-label={t(copied?'message_bubble.copied':'image_preview.copy')} title={t(copied?'message_bubble.copied':'image_preview.copy')}>{copied?<Check size={20}/>:<Copy size={20}/>}</button>
   <button ref={closeButton} type="button" onClick={onClose} aria-label={t('navigation.close','Close')}><X size={23}/></button>
  </div>
  <span className="image-preview-copy-status" role="status">{copyError?t('message_bubble.copy_image_failed'):copied?t('message_bubble.copied'):''}</span>
  <div ref={stage} className={`image-preview-stage ${scale>1?'is-zoomed':''}`} onDoubleClick={()=>{if(scale>1)reset();else zoom(1);}}
   onPointerDown={event=>{if(scale<=1)return;event.currentTarget.setPointerCapture(event.pointerId);drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,panX:pan.x,panY:pan.y};}}
   onPointerMove={event=>{const start=drag.current;if(start?.id===event.pointerId)setPan({x:start.panX+event.clientX-start.x,y:start.panY+event.clientY-start.y});}}
   onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
   {source?<img src={source} alt={image.alt??image.name??''} draggable={false} style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${scale})`}} onError={()=>{setSource(undefined);setError('message_bubble.load_failed_retry');}}/>:!error&&<span role="status">{t('message_list.loading','Loading...')}</span>}
   {error&&<div className="image-preview-error" role="alert"><span>{t(error)}</span>{error!=='storage.expired'&&<button type="button" onClick={()=>setRetry(value=>value+1)}>{t('storage.retry','Retry')}</button>}</div>}
  </div>
  {images.length>1&&<div className="image-preview-navigation"><button type="button" disabled={index===0} onClick={()=>navigate(-1)} aria-label={t('image_preview.previous','Previous image')}><ChevronLeft size={26}/></button><button type="button" disabled={index===images.length-1} onClick={()=>navigate(1)} aria-label={t('image_preview.next','Next image')}><ChevronRight size={26}/></button></div>}
 </div>;
}
