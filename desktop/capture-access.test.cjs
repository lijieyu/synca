const test=require('node:test'),assert=require('node:assert/strict');
const {createCaptureAccess}=require('./app/capture/access.cjs');
test('scroll access uses authenticated profile, independent of login provider',async()=>{
 let token=null,calls=0;const access=createCaptureAccess({getToken:()=>token,fetchProfile:async value=>{calls++;assert.equal(value,'session');return{email:'Jieyu.Li@icloud.com'};}});
 assert.equal(await access(),false);assert.equal(calls,0);token='session';assert.equal(await access(),true);
});
test('other accounts and failed verification are denied',async()=>{
 for(const profile of [{email:'other@icloud.com'},{email:null},{},null])assert.equal(await createCaptureAccess({getToken:()=> 'token',fetchProfile:async()=>profile})(),false);
 assert.equal(await createCaptureAccess({getToken:()=> 'token',fetchProfile:async()=>{throw Error('offline')}})(),false);
});
test('logout and account switching invalidate in-flight owner verification',async()=>{
 for(const next of [null,'other']){let token='owner',finish;const access=createCaptureAccess({getToken:()=>token,fetchProfile:()=>new Promise(resolve=>finish=resolve)});const pending=access();token=next;finish({email:'jieyu.li@icloud.com'});assert.equal(await pending,false);}
});

test('cached authorization is cleared immediately, including same-token relogin',async()=>{
 let finish;const access=createCaptureAccess({getToken:()=> 'owner',fetchProfile:()=>new Promise(resolve=>finish=resolve)});
 assert.equal(access.allowed(),false);let pending=access();finish({email:'jieyu.li@icloud.com'});await pending;assert.equal(access.allowed(),true);
 access.reset();assert.equal(access.allowed(),false);pending=access();access.reset();finish({email:'jieyu.li@icloud.com'});await pending;assert.equal(access.allowed(),false);
});
test('only exact allowlisted email is accepted',async()=>{
 for(const email of ['jieyu.li@icloud.com.evil','jieyu.li+test@icloud.com','jieyu@icloud.com'])assert.equal(await createCaptureAccess({getToken:()=> 'token',fetchProfile:async()=>({email})})(),false);
});
