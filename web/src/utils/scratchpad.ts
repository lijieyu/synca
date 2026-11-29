export interface ScratchDocument {content:string;revision:number;updatedAt?:string|null}
export interface ScratchDraft extends ScratchDocument {dirty:boolean;preserveCurrent?:boolean;baseContent?:string;adoptedDrafts?:Record<string,string>}
export function acceptedDraft(current:ScratchDraft,sent:string,remote:ScratchDocument):ScratchDraft {
 return {...current,revision:remote.revision,...(remote.updatedAt!==undefined?{updatedAt:remote.updatedAt}:{}),...(current.baseContent!==undefined?{baseContent:sent}:{}),dirty:current.content!==sent,...(current.preserveCurrent?{preserveCurrent:false}:{})};
}

/** Conservative three-way merge: a broad overlap stays unresolved rather than losing text. */
export function mergeScratchContent(base:string|undefined,local:string,remote:string):string|null {
 if(local===remote)return local;if(base===undefined)return null;
 if(local===base)return remote;if(remote===base)return local;
 const change=(value:string)=>{
  let from=0;while(from<base.length&&from<value.length&&base[from]===value[from])from++;
  let end=base.length,to=value.length;while(end>from&&to>from&&base[end-1]===value[to-1]){end--;to--;}
  return {from,end,text:value.slice(from,to)};
 };
 const a=change(local),b=change(remote);
 if(a.from===b.from||a.from<b.end&&b.from<a.end)return null;
 const [first,last]=a.from<b.from?[a,b]:[b,a];
 return base.slice(0,first.from)+first.text+base.slice(first.end,last.from)+last.text+base.slice(last.end);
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
  }catch{}
 }
 } catch { /* Storage can be unavailable; the editor reports persistence failure. */ }
 return copies.sort((a,b)=>b.created_at.localeCompare(a.created_at));
}
export function persistScratchDraft(storage:Storage,key:string,writer:string,draft:ScratchDraft) {
 const own=key+':draft:'+writer;
 if(draft.dirty)storage.setItem(own,JSON.stringify({...draft,created_at:new Date().toISOString()}));
 else {
  let adopted:Record<string,string>={};try{adopted=JSON.parse(storage.getItem(key)??'null')?.adoptedDrafts??{};}catch{}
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
 const content=mergeScratchContent(current.baseContent,current.content,remote.content);
 return content===null?null:{...current,content,revision:remote.revision,baseContent:remote.content,dirty:true,preserveCurrent:true};
}
export function chooseCloudDraft(current:ScratchDraft,remote:ScratchDocument):ScratchDraft {
 return {...remote,dirty:false,adoptedDrafts:current.adoptedDrafts};
}
