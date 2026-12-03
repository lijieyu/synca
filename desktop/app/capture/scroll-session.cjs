const {stableFrames}=require('./scroll-stability.cjs');
class ScrollSession{
 constructor({capture,match,input,notify}){Object.assign(this,{capture,match,input,notify});this.mode='auto';this.reason='';this.running=true;this.busy=false;this.manual=null;this.stable=null;this.still=0;this.height=0;this.changing=0;this.cropped=false;}
 publish(){this.notify({mode:this.mode,reason:this.reason,height:this.height,cropped:this.cropped,running:this.running});}
 pause(reason='paused'){this.resumeOnTarget=reason==='target'&&(this.mode==='auto'||this.resumeOnTarget);this.mode='manual';this.reason=reason;this.publish();}
 resume(){if(!this.running)return;this.resumeOnTarget=false;this.mode='auto';this.reason='';this.still=0;this.stable=null;this.changing=0;this.publish();}
 stop(){this.running=false;}
 async step(){
  if(!this.running||this.busy)return;this.busy=true;
  try{
   const before=await this.input.status();if(!this.running)return;
   if(this.manual!==null&&this.manual!==before.manual)this.pause('manual');this.manual=before.manual;
   if(!before.valid){this.pause(before.allowed?'target':'permission');this.stable=null;return;}
   if(this.resumeOnTarget&&before.allowed)this.resume();
   else if(this.reason==='target'){this.reason='manual';this.publish();}
   if(!before.allowed&&this.mode==='auto')this.pause('permission');
   const frame=await this.capture();if(!this.running)return;
   const after=await this.input.status();if(!this.running)return;
   if(!after.valid||after.manual!==this.manual){this.manual=after.manual;this.pause(after.valid?'manual':'target');this.stable=null;return;}
   if(!stableFrames(this.stable,frame)){this.stable=frame;if(++this.changing>=12&&this.mode==='auto')this.pause('unstable');return;}
   this.stable=frame;this.changing=0;const result=await this.match(frame);if(!this.running)return;
   this.height=result.height??this.height;this.cropped=this.cropped||Boolean(result.cropped);
   if(result.kind==='limit'){this.stop();this.pause('limit');return;}
   if(result.kind==='uncertain'){if(this.reason!=='stalled')this.pause('match');return;}
   if(this.reason==='match'&&(result.kind==='appended'||result.kind==='stationary'))this.reason='manual';
   if(result.kind==='stationary')this.still++;else this.still=0;
   if(this.mode==='auto'){
    const latest=await this.input.status();if(!this.running||this.mode!=='auto')return;if(latest.manual!==this.manual){this.manual=latest.manual;this.pause('manual');return;}if(!latest.valid||!latest.allowed){this.pause(latest.valid?'permission':'target');return;}
    if(this.still>=4){this.pause('stalled');return;}
    if(!await this.input.scroll()){if(this.running)this.pause('target');return;}
    this.stable=null;
   }
   this.publish();
  }catch{if(this.running)this.pause('capture');}
  finally{this.busy=false;}
 }
}
module.exports={ScrollSession};
