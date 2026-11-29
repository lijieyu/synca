/** Byte transfer completion is not a server acknowledgment. */
export function transferProgress(sending:boolean, fraction:number|null):{phase:'idle'|'sending'|'uploading'|'confirming';percent:number|null} {
 if(!sending)return {phase:'idle',percent:null};
 if(fraction===null||!Number.isFinite(fraction))return {phase:'sending',percent:null};
 if(fraction>=1)return {phase:'confirming',percent:100};
 return {phase:'uploading',percent:Math.max(0,Math.min(99,Math.round(fraction*100)))};
}
