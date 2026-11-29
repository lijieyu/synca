export interface RecordEditImage {key:string;id?:string;file?:File;preview?:string}
export const RECORD_IMAGE_LIMIT=12;
export function recordEditAction(caption:string,images:readonly RecordEditImage[]):'save'|'confirm-delete' {
 return !caption.trim()&&!images.length?'confirm-delete':'save';
}
export function recordEditPayload(items:readonly RecordEditImage[]):{imageOrder:string[];images:File[]} {
 const images:File[]=[];
 const imageOrder=items.map(item=>{if(item.file){const index=images.push(item.file)-1;return 'new:'+index;}return item.id!;});
 return {imageOrder,images};
}
export function moveRecordImage<T>(images:readonly T[],from:number,to:number):T[] {
 const next=[...images];if(from<0||to<0||from>=next.length||to>=next.length)return next;
 const [image]=next.splice(from,1);next.splice(to,0,image);return next;
}
