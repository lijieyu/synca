import {assertImageCopySession} from './imageCopyPolicy';
import { api } from '../api/client';

export async function copyText(text: string): Promise<void> {
  if (window.syncaDesktop?.copyRecord) return window.syncaDesktop.copyRecord({text});
  await navigator.clipboard.writeText(text);
}

async function imageAsPNG(url: string, expiresAt: string | null | undefined, token: string | null): Promise<Blob> {
  assertImageCopySession(token, localStorage.getItem('authToken'), expiresAt);
  const blob = await api.getProtectedFileBlob(url, { expiresAt, cacheImage: true });
  assertImageCopySession(token, localStorage.getItem('authToken'), expiresAt);
  if (blob.type === 'image/png') return blob;
  const objectURL = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectURL;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context || !canvas.width || !canvas.height) throw new Error('Unsupported image');
    context.drawImage(image, 0, 0);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Image conversion failed')), 'image/png'));
    assertImageCopySession(token, localStorage.getItem('authToken'), expiresAt);
    return png;
  } finally { URL.revokeObjectURL(objectURL); }
}

type CopyImage = {url:string;expiresAt?:string|null};
async function copyImageResource(resource:CopyImage|Promise<CopyImage>,token:string|null):Promise<void> {
  assertImageCopySession(token,localStorage.getItem('authToken'));
  if(window.syncaDesktop?.copyRecord){
    const image=await resource;
    assertImageCopySession(token,localStorage.getItem('authToken'),image.expiresAt);
    await window.syncaDesktop.copyRecord({attachment:{url:image.url,name:'',kind:'image',expiresAt:image.expiresAt}});
    assertImageCopySession(token,localStorage.getItem('authToken'),image.expiresAt);
    return;
  }
  if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw new Error('Image clipboard is not supported');
  // Register the clipboard request in the original gesture, including async asset resolution on Safari.
  const image=Promise.resolve(resource).then(asset=>imageAsPNG(asset.url,asset.expiresAt,token));
  void image.catch(()=>{});
  await navigator.clipboard.write([new ClipboardItem({'image/png':image})]);
  assertImageCopySession(token,localStorage.getItem('authToken'));
}
export function copyProtectedImage(url:string,expiresAt?:string|null,token=localStorage.getItem('authToken')):Promise<void>{
  return copyImageResource({url,expiresAt},token);
}
export function copyOwnedMarkdownImage(id:string):Promise<void>{
  const token=localStorage.getItem('authToken'),account=localStorage.getItem('userId');
  if(!account)return Promise.reject(new DOMException('Session changed','AbortError'));
  const image=api.markdownImageAsset(account,id).then(asset=>{
    assertImageCopySession(token,localStorage.getItem('authToken'),asset?.attachmentExpiresAt);
    if(!asset?.imageUrl||asset.attachmentExpired)throw new Error('Image unavailable');
    return {url:asset.imageUrl,expiresAt:asset.attachmentExpiresAt};
  });
  void image.catch(()=>{});
  return copyImageResource(image,token);
}
