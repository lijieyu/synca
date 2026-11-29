/** Never create an object URL for a request that outlived its dialog or account. */
export async function loadPreviewImage(load:()=>Promise<Blob>,signal:AbortSignal,isCurrent:()=>boolean,createURL:(blob:Blob)=>string=URL.createObjectURL):Promise<string> {
 const blob=await load();
 if(signal.aborted||!isCurrent())throw new DOMException('Image preview closed','AbortError');
 return createURL(blob);
}
