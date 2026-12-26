import type {ScratchDraft,ScratchDocument} from './scratchpad';

export interface ScratchSyncState {
 draft:ScratchDraft;
 active:boolean;
 visible:boolean;
 composing:boolean;
 blocked:boolean;
 valid:boolean;
 localSaved:boolean;
}
export type ScratchSyncFeedback='saved'|'latest'|'failed'|'local-error'|'conflict';
interface ScratchSyncIO {
 state:()=>ScratchSyncState;
 version:()=>Promise<{revision:number;updatedAt:string|null}>;
 read:()=>Promise<ScratchDocument>;
 persist:(draft:ScratchDraft)=>void;
 reconcile:(remote:ScratchDocument)=>boolean;
 save:(draft:ScratchDraft,mutationId:string)=>Promise<ScratchDocument>;
 accept:(sent:string,remote:ScratchDocument)=>void;
 receive:(remote:ScratchDocument)=>void;
 /** True means a conflict was merged locally and can be retried. */
 failure:(error:unknown)=>boolean;
 success:()=>void;
 feedback:(result:ScratchSyncFeedback)=>void;
}
/** Serializes autosave and explicit requests; feedback waits for the final document acknowledgment. */
export class ScratchSyncCoordinator {
 private running=false;
 private manual=false;
 private changed=false;
 private saving=false;
 private io:ScratchSyncIO;
 constructor(io:ScratchSyncIO){this.io=io;}
 get busy(){return this.running;}
 async request(manual=false):Promise<void> {
  const initial=this.io.state();
  if(!initial.valid){this.manual=false;this.changed=false;return;}
  if(manual){this.manual=true;this.changed ||= initial.draft.dirty||this.saving;}
  if(this.running||initial.composing)return;
  if(initial.blocked){this.finish('conflict');return;}
  if(!this.manual&&!initial.draft.dirty&&(!initial.active||!initial.visible))return;
  this.running=true;
  let merges=0;
  try {
   do {
    const state=this.io.state();
    if(!state.valid){this.manual=false;this.changed=false;return;}
    if(state.composing)return; // Resume the pending explicit request after compositionend.
    if(state.blocked){this.finish('conflict');return;}
    const snapshot={...state.draft};
    try {
     if(snapshot.dirty){
      this.saving=true;
      const pending=snapshot.uncertainWrite;
      if(pending&&pending.content!==snapshot.content){
       // The previous upload may have committed. Resolve its baseline before
       // assigning a new mutation ID, including after a crash or tab reload.
       const remote=await this.io.read();
       const latest=this.io.state();
       if(!latest.valid||latest.composing||latest.draft.content!==snapshot.content)return;
       if(remote.revision!==snapshot.revision){
        if(!this.io.reconcile(remote)){this.finish('conflict');return;}
        this.io.success();
        if(this.manual&&++merges<3)continue;
        this.finish(this.io.state().draft.dirty?'failed':'saved');return;
       }
      }
      if(!pending||pending.content!==snapshot.content){
       snapshot.uncertainWrite={content:snapshot.content,mutationId:crypto.randomUUID()};
       this.io.persist(snapshot);
      }
      const result=await this.io.save(snapshot,snapshot.uncertainWrite!.mutationId);
      if(!this.io.state().valid){this.manual=false;this.changed=false;return;}
      this.io.accept(snapshot.content,result);this.changed ||= this.manual;
     }else{
      const version=await this.io.version();
      if(!this.io.state().valid){this.manual=false;this.changed=false;return;}
      if(version.revision!==snapshot.revision){
       // A local edit or IME started during the check: preserve it and retry later.
       const latest=this.io.state();
       if(!latest.draft.dirty&&!latest.composing){
        const remote=await this.io.read();
        const after=this.io.state();
        if(!after.valid){this.manual=false;this.changed=false;return;}
        if(!after.draft.dirty&&!after.composing)this.io.receive(remote);
       }
      }
     }
     this.io.success();
    }catch(error){
     if(!this.io.state().valid){this.manual=false;this.changed=false;return;}
     const merged=this.io.failure(error);
     if(this.io.state().composing)return;
     if(merged&&this.manual&&++merges<3)continue;
     this.finish(this.io.state().blocked?'conflict':this.io.state().localSaved?'failed':'local-error');return;
    }finally{this.saving=false;}
    const after=this.io.state();
    if(after.composing)return;
    if(this.manual&&after.draft.dirty)continue;
    this.finish(after.localSaved?(this.changed?'saved':'latest'):'local-error');
    return;
   }while(this.manual);
  }finally{this.running=false;}
 }
 private finish(result:ScratchSyncFeedback){
  const notify=this.manual;this.manual=false;this.changed=false;
  if(notify&&this.io.state().valid)this.io.feedback(result);
 }
}

/** A successful request, not another failure, resets the network grace period. */
export class ScratchFailureWindow {
 private firstFailure:number|null=null;
 fail(now:number){this.firstFailure??=now;}
 recover(){this.firstFailure=null;}
 visible(now:number){return this.firstFailure!==null&&now-this.firstFailure>=60_000;}
}

/** Undoing an unsent edit must not create a no-op upload or advance the timestamp. */
export function editedScratchDraft(current:ScratchDraft,content:string):ScratchDraft {
 if(content===current.content)return current;
 const baseContent=current.dirty?current.baseContent:current.content;
 const dirty=!!current.uncertainWrite||baseContent===undefined||content!==baseContent;
 return {...current,baseContent,content,dirty,...(!dirty&&current.preserveCurrent?{preserveCurrent:false}:{})};
}
