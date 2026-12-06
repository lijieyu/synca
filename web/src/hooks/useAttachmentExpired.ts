import {useEffect,useState} from 'react';

/** Attachment retention remains a hard deadline even while a cached image stays mounted. */
export function useAttachmentExpired(expiresAt?: string | null, expired = false): boolean {
 const [,tick]=useState(0);
 const deadline=expiresAt ? Date.parse(expiresAt) : Infinity;
 useEffect(()=>{
  if(!Number.isFinite(deadline))return;
  let timer:number;
  const schedule=()=>{
   const remaining=deadline-Date.now();
   if(remaining<=0){tick(value=>value+1);return;}
   timer=window.setTimeout(schedule,Math.min(remaining,2147483647));
  };
  schedule();return()=>window.clearTimeout(timer);
 },[deadline]);
 return expired || !(deadline>Date.now());
}
