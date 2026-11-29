import {splitComposedRecord} from '../markdown/composedRecord.ts';
import {fromMarkdown} from 'mdast-util-from-markdown';
import {gfmFromMarkdown} from 'mdast-util-gfm';
import {gfm} from 'micromark-extension-gfm';
import type {RootContent,PhrasingContent} from 'mdast';

export type RecordCopy = {kind:'text';text:string}|{kind:'image';id:string}|{kind:'multiple-images'};
const ownedID=(url:string)=>/^synca-image:([0-9a-f-]{36})$/i.exec(url)?.[1];

/** Keep the author's caption formatting, excluding owned-image syntax and internal URLs. */
export function classifyRecordCopy(source:string,composedImageIds?:readonly string[]):RecordCopy {
 const parts=splitComposedRecord(source,composedImageIds);
 if(parts){const caption=classifyRecordCopy(parts.caption);if(caption.kind==='text')return caption.text?caption:classifyRecordCopy(parts.images);}
 const tree=fromMarkdown(source,{extensions:[gfm()],mdastExtensions:[gfmFromMarkdown()]});
 const definitions=new Map<string,string>();
 const collect=(nodes:readonly (RootContent|PhrasingContent)[])=>{for(const node of nodes){if(node.type==='definition')definitions.set(node.identifier.toUpperCase(),node.url);if('children'in node)collect(node.children);}};collect(tree.children);
 const ids:string[]=[],ranges:{start:number;end:number}[]=[];
 const remove=(node:RootContent|PhrasingContent)=>{const start=node.position?.start.offset,end=node.position?.end.offset;if(start!==undefined&&end!==undefined)ranges.push({start,end});};
 const visit=(node:RootContent|PhrasingContent):boolean=>{
  if(node.type==='definition'&&ownedID(node.url)){remove(node);return true;}
  if(node.type==='image'||node.type==='imageReference'){
   const id=ownedID(node.type==='image'?node.url:definitions.get(node.identifier.toUpperCase())??'');
   if(id){ids.push(id);remove(node);return true;}return false;
  }
  if(node.type==='text'&&!node.value.trim())return true;
  if('children'in node){const empty=node.children.map(visit).every(Boolean);if(empty)remove(node);return empty;}
  return false;
 };
 tree.children.forEach(visit);
 ranges.sort((a,b)=>a.start-b.start||b.end-a.end);
 let cursor=0,text='';for(const range of ranges){if(range.start<cursor)continue;text+=source.slice(cursor,range.start);cursor=range.end;}text+=source.slice(cursor);
 text=text.replace(/synca-image:[^\s)\]<>"']+/gi,'').trim();
 if(text||!ids.length)return {kind:'text',text};
 return ids.length===1?{kind:'image',id:ids[0]}:{kind:'multiple-images'};
}

export function assertImageCopySession(expected:string|null,current:string|null,expiresAt?:string|null,now=Date.now()):void {
 if(!expected||expected!==current)throw new DOMException('Session changed','AbortError');
 if(expiresAt&&Date.parse(expiresAt)<=now)throw new Error('Image expired');
}
