import {useEffect,useState,type ReactNode} from 'react';
import {Check,Copy,Image as ImageIcon,RotateCw} from 'lucide-react';
import {copyProtectedImage} from '../utils/clipboard';
import {api,type SyncaMessage} from '../api/client';
import {useAuth} from '../contexts/AuthContext';
import type {MarkdownNode} from '../markdown/parse';
import {useTranslation} from 'react-i18next';
import {imageGallery,openImagePreview} from '../utils/imagePreview';
import {imageDisplayWidth} from '../utils/imageGeometry';
import {Toast} from './Toast';
import {useAttachmentExpired} from '../hooks/useAttachmentExpired';
import './MarkdownImage.css';

/** Shared authenticated image presentation, including warm decoded sources. */
type ImageControls={draggable?:boolean;before?:ReactNode;after?:ReactNode};
export function ProtectedMarkdownImage({asset,alt='',controls,unavailable=false,onRetry,defer=false}:{asset?:SyncaMessage;defer?:boolean;alt?:string;controls?:ImageControls;unavailable?:boolean;onRetry?:()=>void}){
 const {t}=useTranslation();const [failed,setFailed]=useState(false),[copying,setCopying]=useState(false),[copied,setCopied]=useState(false);
 useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),2000);return()=>clearTimeout(timer);},[copied]);
 const [loadError,setLoadError]=useState(false),[retry,setRetry]=useState(0);
 const token=localStorage.getItem('authToken');
 const expired=useAttachmentExpired(asset?.attachmentExpiresAt,asset?.attachmentExpired??false);
 const cached=asset?.imageUrl?api.cachedImageSource(asset.imageUrl,asset.attachmentExpiresAt):null;
 const [loaded,setLoaded]=useState<{url:string;assetURL:string;token:string|null}>();
 useEffect(()=>{
  let live=true,objectURL:string|undefined;const controller=new AbortController(),assetURL=asset?.imageUrl;
  setLoadError(false);
  if(assetURL&&token){const warm=api.cachedImageSource(assetURL,asset?.attachmentExpiresAt);if(warm){setLoaded({url:warm,assetURL,token});return;}
  if(defer)return;
  void api.getProtectedFileBlob(assetURL,{cacheImage:true,signal:controller.signal,expiresAt:asset?.attachmentExpiresAt}).then(blob=>{
   if(!live||token!==localStorage.getItem('authToken'))return;
   const shared=api.cachedImageSource(assetURL,asset?.attachmentExpiresAt);
   if(!shared)objectURL=URL.createObjectURL(blob);setLoaded({url:shared??objectURL!,assetURL,token});
  }).catch(()=>{if(live&&!controller.signal.aborted)setLoadError(true);});}
  return()=>{live=false;controller.abort();if(objectURL)URL.revokeObjectURL(objectURL);};
 },[asset?.imageUrl,asset?.attachmentExpiresAt,token,retry,defer]);
 const source=cached??(loaded&&loaded.assetURL===asset?.imageUrl&&loaded.token===token?loaded.url:null);
 const broken=unavailable||loadError||expired;
 const retryLoad=()=>{if(asset?.imageUrl)api.invalidateImageSource(asset.imageUrl);setLoaded(undefined);setLoadError(false);setRetry(value=>value+1);onRetry?.();};
 const copy=async()=>{if(!asset?.imageUrl||copying)return;setCopying(true);setCopied(false);try{await copyProtectedImage(asset.imageUrl,asset.attachmentExpiresAt,token);setCopied(true);}catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setFailed(true);}finally{setCopying(false);}};
 const preview=(element:HTMLImageElement)=>{if(asset?.imageUrl)void openImagePreview(asset.imageUrl,asset.attachmentExpiresAt,imageGallery(element)).catch(()=>setFailed(true));};
 const size=(image:HTMLImageElement)=>{
  let item:HTMLElement=image;while(item.parentElement&&!item.parentElement.classList.contains('markdown-image-row'))item=item.parentElement;
  if(!item.parentElement?.classList.contains('markdown-image-row'))return;
  item.style.setProperty('--image-width',`${imageDisplayWidth(image.naturalWidth,image.naturalHeight)}px`);
  // Deleting or moving a sibling can leave a single image without another load event.
  if(item.closest('.scratchpad'))item.style.setProperty('--note-image-width',`${image.naturalWidth}px`);
 };
 return <><span className="owned-image-frame">{source&&!broken?<img draggable={false} data-image-movable={controls?.draggable||undefined} className="markdown-owned-image message-image" src={source} decoding="async" onError={()=>setLoadError(true)} alt={alt} data-preview-url={asset?.imageUrl} data-preview-expires={asset?.attachmentExpiresAt??undefined} data-preview-name={asset?.fileName??alt} onLoad={event=>size(event.currentTarget)} role="button" tabIndex={0} aria-label={t('image_preview.open','Open image')} onClick={event=>{event.preventDefault();event.stopPropagation();preview(event.currentTarget);}} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();preview(event.currentTarget);}}}/>:broken?<button type="button" className="markdown-image-placeholder" disabled={expired} aria-label={t(expired?'storage.expired':'message_bubble.load_failed_retry')} title={t(expired?'storage.expired':'message_bubble.load_failed_retry')} onClick={retryLoad}><RotateCw size={22}/></button>:<span className="markdown-image-placeholder" role="img" aria-label={t('message_list.loading')}><ImageIcon size={24} aria-hidden="true"/></span>}{(controls||source&&!broken)&&<span className="image-toolbar">{controls?.before}{source&&!broken&&<button type="button" className="image-copy-button" disabled={copying} aria-label={t(copied?'message_bubble.copied':'image_preview.copy')} title={t(copied?'message_bubble.copied':'image_preview.copy')} onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.preventDefault();event.stopPropagation();void copy();}}>{copied?<Check size={16}/>:<Copy size={16}/>}</button>}{controls?.after}</span>}<span className="copy-announcement" role="status">{copied?t('message_bubble.copied'):''}</span></span><Toast visible={failed} onClose={()=>setFailed(false)} message={t('storage.action_failed')} variant="error"/></>;
}

export function OwnedMarkdownImage({node,controls,defer=false}:{node:MarkdownNode;controls?:ImageControls;defer?:boolean}){
 const {userId,token}=useAuth();const [retry,setRetry]=useState(0);
 const [resolved,setResolved]=useState<{account:string;token:string;id:string;asset:SyncaMessage|null}>();
 const id=node.url?.slice('synca-image:'.length)??'';
 useEffect(()=>{
  let live=true;
  if(!defer&&userId&&token)void api.markdownImageAsset(userId,id).then(asset=>{if(live)setResolved({account:userId,token,id,asset});}).catch(()=>{if(live)setResolved({account:userId,token,id,asset:null});});
  return()=>{live=false;};
 },[id,userId,token,retry,defer]);
 const asset=(userId?api.cachedMarkdownImageAsset(userId,id):undefined)??(resolved?.account===userId&&resolved?.token===token&&resolved?.id===id?resolved.asset:undefined);
 return <ProtectedMarkdownImage defer={defer} asset={asset??undefined} alt={node.alt} unavailable={asset===null} onRetry={()=>{if(userId&&asset===null)api.invalidateMarkdownImageIndex(userId);setRetry(value=>value+1);}} controls={controls}/>;
}
