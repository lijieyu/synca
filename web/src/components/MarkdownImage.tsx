import {useEffect,useState,type ReactNode} from 'react';
import {Check,Copy} from 'lucide-react';
import {copyProtectedImage} from '../utils/clipboard';
import {api,type SyncaMessage} from '../api/client';
import {useAuth} from '../contexts/AuthContext';
import type {MarkdownNode} from '../markdown/parse';
import {useTranslation} from 'react-i18next';
import {imageGallery,openImagePreview} from '../utils/imagePreview';
import {imageDisplayWidth} from '../utils/imageGeometry';
import {Toast} from './Toast';
import './MarkdownImage.css';

/** Shared authenticated image presentation. Source fallback stays visible until loading succeeds. */
type ImageControls={draggable?:boolean;before?:ReactNode;after?:ReactNode};
export function ProtectedMarkdownImage({asset,alt='',fallback,controls}:{asset?:SyncaMessage;alt?:string;fallback?:string;controls?:ImageControls}){
 const {t}=useTranslation();const [failed,setFailed]=useState(false),[copying,setCopying]=useState(false),[copied,setCopied]=useState(false);
 useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),2000);return()=>clearTimeout(timer);},[copied]);
 const token=localStorage.getItem('authToken');
 const [loaded,setLoaded]=useState<{url:string;assetURL:string;token:string|null}>();
 useEffect(()=>{
  let live=true,objectURL:string|undefined;const controller=new AbortController(),assetURL=asset?.imageUrl;
  if(assetURL&&token)void api.getProtectedFileBlob(assetURL,{cacheImage:true,signal:controller.signal,expiresAt:asset?.attachmentExpiresAt}).then(blob=>{
   if(!live||token!==localStorage.getItem('authToken'))return;
   objectURL=URL.createObjectURL(blob);setLoaded({url:objectURL,assetURL,token});
  }).catch(()=>{});
  return()=>{live=false;controller.abort();if(objectURL)URL.revokeObjectURL(objectURL);};
 },[asset?.imageUrl,asset?.attachmentExpiresAt,token]);
 const copy=async()=>{if(!asset?.imageUrl||copying)return;setCopying(true);setCopied(false);try{await copyProtectedImage(asset.imageUrl,asset.attachmentExpiresAt,token);setCopied(true);}catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setFailed(true);}finally{setCopying(false);}};
 const preview=(element:HTMLImageElement)=>{if(asset?.imageUrl)void openImagePreview(asset.imageUrl,asset.attachmentExpiresAt,imageGallery(element)).catch(()=>setFailed(true));};
 const size=(image:HTMLImageElement)=>{
  let item:HTMLElement=image;while(item.parentElement&&!item.parentElement.classList.contains('markdown-image-row'))item=item.parentElement;
  if(item.parentElement?.classList.contains('markdown-image-row'))item.style.setProperty('--image-width',`${imageDisplayWidth(image.naturalWidth,image.naturalHeight)}px`);
 };
 return <><span className="owned-image-frame">{loaded&&loaded.assetURL===asset?.imageUrl&&loaded.token===token?<img draggable={controls?.draggable??false} className="markdown-owned-image message-image" src={loaded.url} alt={alt} data-preview-url={asset?.imageUrl} data-preview-expires={asset?.attachmentExpiresAt??undefined} data-preview-name={asset?.fileName??alt} onLoad={event=>size(event.currentTarget)} role="button" tabIndex={0} aria-label={t('image_preview.open','Open image')} onClick={event=>{event.preventDefault();event.stopPropagation();preview(event.currentTarget);}} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();preview(event.currentTarget);}}}/>:<span>{fallback??(alt||'▧')}</span>}{(controls||loaded&&loaded.assetURL===asset?.imageUrl&&loaded.token===token)&&<span className="image-toolbar">{controls?.before}{loaded&&loaded.assetURL===asset?.imageUrl&&loaded.token===token&&<button type="button" className="image-copy-button" disabled={copying} aria-label={t(copied?'message_bubble.copied':'image_preview.copy')} title={t(copied?'message_bubble.copied':'image_preview.copy')} onPointerDown={event=>event.stopPropagation()} onClick={event=>{event.preventDefault();event.stopPropagation();void copy();}}>{copied?<Check size={16}/>:<Copy size={16}/>}</button>}{controls?.after}</span>}<span className="copy-announcement" role="status">{copied?t('message_bubble.copied'):''}</span></span><Toast visible={failed} onClose={()=>setFailed(false)} message={t('storage.action_failed')} variant="error"/></>;
}

export function OwnedMarkdownImage({node,controls}:{node:MarkdownNode;controls?:ImageControls}){
 const {userId,token}=useAuth();
 const [resolved,setResolved]=useState<{account:string;token:string;id:string;asset:SyncaMessage|null}>();
 const id=node.url?.slice('synca-image:'.length)??'';
 useEffect(()=>{
  let live=true;
  if(userId&&token)void api.markdownImageAsset(userId,id).then(asset=>{if(live)setResolved({account:userId,token,id,asset});}).catch(()=>{});
  return()=>{live=false;};
 },[id,userId,token]);
 const asset=resolved?.account===userId&&resolved?.token===token&&resolved?.id===id?resolved.asset:undefined;
 return <ProtectedMarkdownImage asset={asset??undefined} alt={node.alt} fallback={node.source} controls={controls}/>;
}
