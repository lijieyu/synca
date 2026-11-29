import {useEffect,useState} from 'react';
import {api,type SyncaMessage} from '../api/client';
import {useAuth} from '../contexts/AuthContext';
import type {MarkdownNode} from '../markdown/parse';
import {useTranslation} from 'react-i18next';
import {openImagePreview} from '../utils/imagePreview';
import {Toast} from './Toast';
import './MarkdownImage.css';

/** Shared authenticated image presentation. Source fallback stays visible until loading succeeds. */
export function ProtectedMarkdownImage({asset,alt='',fallback}:{asset?:SyncaMessage;alt?:string;fallback?:string}){
 const {t}=useTranslation();const [failed,setFailed]=useState(false);
 const token=localStorage.getItem('authToken');
 const [loaded,setLoaded]=useState<{url:string;assetURL:string;token:string|null}>();
 useEffect(()=>{
  let live=true,objectURL:string|undefined;const assetURL=asset?.imageUrl;
  if(assetURL&&token)void api.getProtectedFileBlob(assetURL,{cacheImage:true}).then(blob=>{
   if(!live||token!==localStorage.getItem('authToken'))return;
   objectURL=URL.createObjectURL(blob);setLoaded({url:objectURL,assetURL,token});
  }).catch(()=>{});
  return()=>{live=false;if(objectURL)URL.revokeObjectURL(objectURL);};
 },[asset?.imageUrl,token]);
 const preview=()=>{if(asset?.imageUrl)void openImagePreview(asset.imageUrl,asset.attachmentExpiresAt).catch(()=>setFailed(true));};
 return <>{loaded&&loaded.assetURL===asset?.imageUrl&&loaded.token===token?<img draggable={false} className="markdown-owned-image message-image" src={loaded.url} alt={alt} role="button" tabIndex={0} aria-label={t('image_preview.open','Open image')} onClick={preview} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();preview();}}}/>:<span>{fallback??(alt||'▧')}</span>}<Toast visible={failed} onClose={()=>setFailed(false)} message={t('storage.action_failed')} variant="error"/></>;
}

export function OwnedMarkdownImage({node}:{node:MarkdownNode}){
 const {userId,token}=useAuth();
 const [resolved,setResolved]=useState<{account:string;token:string;id:string;asset:SyncaMessage|null}>();
 const id=node.url?.slice('synca-image:'.length)??'';
 useEffect(()=>{
  let live=true;
  if(userId&&token)void api.markdownImageAsset(userId,id).then(asset=>{if(live)setResolved({account:userId,token,id,asset});}).catch(()=>{});
  return()=>{live=false;};
 },[id,userId,token]);
 const asset=resolved?.account===userId&&resolved?.token===token&&resolved?.id===id?resolved.asset:undefined;
 return <ProtectedMarkdownImage asset={asset??undefined} alt={node.alt} fallback={node.source}/>;
}
