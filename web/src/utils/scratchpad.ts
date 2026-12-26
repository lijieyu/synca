import {diffLines} from 'diff';
export interface ScratchDocument {content:string;revision:number;updatedAt?:string|null}
export interface ScratchDraft extends ScratchDocument {dirty:boolean;uncertainWrite?:{content:string;mutationId:string};preserveCurrent?:boolean;baseContent?:string;adoptedDrafts?:Record<string,string>}
export function acceptedDraft(current:ScratchDraft,sent:string,remote:ScratchDocument):ScratchDraft {
 const acknowledged={...current};
 delete acknowledged.uncertainWrite;
 return {...acknowledged,revision:remote.revision,...(remote.updatedAt!==undefined?{updatedAt:remote.updatedAt}:{}),...(current.baseContent!==undefined?{baseContent:sent}:{}),dirty:current.content!==sent,...(current.preserveCurrent?{preserveCurrent:false}:{})};
}

type TextChange = {from:number;end:number;text:string};

function trimChange(from:number,removed:string,added:string):TextChange {
 let start=0,end=removed.length,to=added.length;
 while(start<end && start<to && removed[start]===added[start])start++;
 while(end>start && to>start && removed[end-1]===added[to-1]){end--;to--;}
 return {from:from+start,end:from+end,text:added.slice(start,to)};
}

function mergeChanges(base:string,changes:TextChange[]):string|null {
 const ordered=changes.sort((a,b)=>a.from-b.from || a.end-b.end);
 let result='',offset=0,previous:TextChange|undefined;
 for(const change of ordered){
  if(previous?.from===change.from && previous.end===change.end && previous.text===change.text)continue;
  if(change.from<offset || previous?.from===change.from)return null;
  result+=base.slice(offset,change.from)+change.text;
  offset=change.end;previous=change;
 }
 return result+base.slice(offset);
}

function lineChanges(base:string,edited:string):TextChange[]|null {
 // Bound worst-case work for a 250k note rewritten on both devices.
 const parts=diffLines(base,edited,{maxEditLength:512,timeout:120});
 if(!parts)return null;
 const changes:TextChange[]=[];
 let offset=0,removed='',added='';
 function flush(){
  if(!removed&&!added)return;
  changes.push(trimChange(offset,removed,added));
  offset+=removed.length;removed='';added='';
 }
 for(const part of parts){
  if(part.added)added+=part.value;
  else if(part.removed)removed+=part.value;
  else{flush();offset+=part.value.length;}
 }
 flush();
 return changes;
}

export function mergeScratchContent(base:string|undefined,local:string,remote:string):string|null {
 if(local===remote)return local;if(base===undefined)return null;
 if(local===base)return remote;if(remote===base)return local;
 const simple=mergeChanges(base,[trimChange(0,base,local),trimChange(0,base,remote)]);
 if(simple!==null)return simple;
 const left=lineChanges(base,local),right=lineChanges(base,remote);
 return left&&right ? mergeChanges(base,[...left,...right]) : null;
}
export function remoteDraft(current:ScratchDraft,remote:ScratchDocument):ScratchDraft {
 return current.dirty ? current : {...remote,dirty:false,...(current.adoptedDrafts?{adoptedDrafts:current.adoptedDrafts}:{})};
}

// Each editor owns its unsynced key. A clean poll in another tab cannot erase it.
export type LocalScratchCopy = ScratchDraft & {id:string;created_at:string};
export function localScratchCopies(storage:Storage,key:string):LocalScratchCopy[] {
 const copies:LocalScratchCopy[]=[];
 try { const acknowledged=JSON.parse(storage.getItem(key)??'null');const adopted=acknowledged?.dirty?{}:acknowledged?.adoptedDrafts??{};for(let i=0;i<storage.length;i++) {
  const id=storage.key(i);if(!id||(id!==key&&!id.startsWith(key+':draft:')))continue;
  try{const value=JSON.parse(storage.getItem(id)??'null');
   if(value?.dirty&&typeof value.content==='string'&&Number.isInteger(value.revision)&&!(typeof adopted[id]==='string'&&adopted[id]===(value.created_at??new Date(0).toISOString())))copies.push({...value,id,created_at:value.created_at??new Date(0).toISOString()});
  }catch{ /* A malformed copy does not invalidate other local copies. */ }
 }
 } catch { /* Storage can be unavailable; the editor reports persistence failure. */ }
 return copies.sort((a,b)=>b.created_at.localeCompare(a.created_at));
}
export function persistScratchDraft(storage:Storage,key:string,writer:string,draft:ScratchDraft) {
 const own=key+':draft:'+writer;
 if(draft.dirty)storage.setItem(own,JSON.stringify({...draft,created_at:new Date().toISOString()}));
 else {
  let adopted:Record<string,string>={};try{adopted=JSON.parse(storage.getItem(key)??'null')?.adoptedDrafts??{};}catch{ /* No readable adoption history. */ }
  storage.setItem(key,JSON.stringify({...draft,...(draft.adoptedDrafts||Object.keys(adopted).length?{adoptedDrafts:{...adopted,...draft.adoptedDrafts}}:{})}));storage.removeItem(own);
 }
}

export const SCRATCH_MAX_LENGTH=250_000;
export const canSaveScratch=(content:string)=>content.length<=SCRATCH_MAX_LENGTH;
/** Hold conflict revisions until the IME's final document update has landed. */
export class CompositionGate<T> {
 active=false;
 private pending:T|undefined;
 start(){this.active=true;}
 defer(value:T){if(!this.active)return false;this.pending=value;return true;}
 finish(){this.active=false;const value=this.pending;this.pending=undefined;return value;}
}
export function mergedConflictDraft(current:ScratchDraft,remote:ScratchDocument):ScratchDraft|null {
 if(remote.revision<current.revision)return null;
 const ourWrite=remote.revision>current.revision&&current.uncertainWrite?.content===remote.content;
 // Returning to the base may be an intentional undo. Never infer consent
 // to replace it with an unrelated version from a second device.
 if(current.uncertainWrite&&!ourWrite&&current.content===current.baseContent&&current.content!==remote.content)return null;
 const content=ourWrite?current.content:mergeScratchContent(current.baseContent,current.content,remote.content);
 if(content===null)return null;
 const dirty=content!==remote.content;
 return {...current,uncertainWrite:undefined,content,updatedAt:remote.updatedAt,revision:remote.revision,baseContent:remote.content,dirty,preserveCurrent:dirty};
}
export function chooseCloudDraft(current:ScratchDraft,remote:ScratchDocument):ScratchDraft {
 return {...remote,dirty:false,adoptedDrafts:current.adoptedDrafts};
}
