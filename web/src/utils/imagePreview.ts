export interface PreviewImage {url:string;expiresAt?:string|null;name?:string;alt?:string}
let closeActive:(()=>void)|undefined;
let request=0;

export function closeImagePreview(){request++;closeActive?.();closeActive=undefined;}

/** Lazy mounted, in-page viewer shared by record and note images. */
export async function openImagePreview(url:string,expiresAt?:string|null,gallery:PreviewImage[]=[{url,expiresAt}]) {
 closeImagePreview();
 const current=++request,token=localStorage.getItem('authToken');
 if(!token)throw new DOMException('Session changed','AbortError');
 const {mountImagePreview}=await import('./mountImagePreview');
 if(current!==request||token!==localStorage.getItem('authToken'))return;
 const items=gallery.length?gallery:[{url,expiresAt}];
 closeActive=mountImagePreview(items,Math.max(0,items.findIndex(image=>image.url===url)),token,()=>{closeActive=undefined;});
}

/** Scope a gallery to the same record or note; only owned, resolved assets are included. */
export function imageGallery(element:HTMLElement):PreviewImage[]{
 const scope=element.closest('.scratch-editor,.message-bubble')??element;
 const seen=new Set<string>();
 return [...scope.querySelectorAll<HTMLElement>('[data-preview-url]')].flatMap(image=>{
  const url=image.dataset.previewUrl;if(!url||seen.has(url))return [];seen.add(url);
  return [{url,expiresAt:image.dataset.previewExpires||undefined,name:image.dataset.previewName,alt:image.getAttribute('alt')??''}];
 });
}
