import {api} from '../api/client';

/** Shared record/Markdown preview: open synchronously to retain the browser user gesture. */
export async function openImagePreview(url:string,expiresAt?:string|null) {
 const target=window.open('','_blank');
 if(target)target.opener=null;
 try {
  const objectURL=await api.openProtectedFile(url,expiresAt);
  if(target)target.location.href=objectURL;
  else window.open(objectURL,'_blank','noopener,noreferrer');
  window.setTimeout(()=>URL.revokeObjectURL(objectURL),60_000);
 }catch(error){target?.close();throw error;}
}
