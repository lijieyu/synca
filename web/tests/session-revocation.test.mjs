import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { logoutQueue } from '../src/api/logoutQueue.ts';

function storage() {
  const values = new Map();
  return { values, get length(){return values.size}, key:i=>[...values.keys()][i],
    getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k) };
}

test('offline sign-out persists only a logout proof, retried after reload without using the next login', async()=>{
  const store=storage(), old=crypto.randomUUID();
  const first=logoutQueue(store,async()=>{throw Error('Offline')});
  await first.revoke(old);
  assert.equal(store.length,1);
  assert.ok(!JSON.stringify([...store.values]).includes(old));
  store.setItem('authToken','other-login');
  const requests=[];
  const retry=logoutQueue(store,async(path,init)=>{requests.push({path,...init});return new Response(null,{status:204})});
  await Promise.all([retry.flush(),retry.flush()]);
  assert.equal(requests.length,1);
  const sent=requests[0];
  assert.equal(sent.path,'/me/logout');
  assert.equal(sent.method,'POST');
  assert.equal(sent.headers.Authorization,'Logout '+createHash('sha256').update('synca-logout-v1:'+old).digest('hex'));
  assert.equal(sent.redirect,'error');
  assert.deepEqual([...store.values],[['authToken','other-login']]);
});
test('a failed logout stays isolated and another sign-out can succeed',async()=>{
  const store=storage(), attempts=[];
  const q=logoutQueue(store,async(_,init)=>{
    attempts.push(init.headers.Authorization);
    return new Response(null,{status:attempts.length===1?503:204});
  });
  await q.revoke('first');
  await q.revoke('second');
  assert.equal(store.length,1);
  await q.flush();
  assert.equal(store.length,0);
  assert.equal(attempts[0],attempts[2]);
  assert.notEqual(attempts[1],attempts[2]);
});

test('repeated focus avoids re-scanning unrelated app storage but reconnect recovers other-tab logouts',async()=>{
  const store=storage();
  for(let n=0;n<500;n++)store.setItem('other'+n,String(n));
  let reads=0, sent=0;
  const key=store.key;
  store.key=i=>{reads++;return key(i)};
  const q=logoutQueue(store,async()=>{sent++;return new Response(null,{status:204})});
  await q.flush();
  for(let n=0;n<10;n++)await q.flush(false);
  assert.equal(reads,500);
  await logoutQueue(store,async()=>{throw Error('offline')}).revoke('other-session');
  await q.flush();
  assert.equal(sent,1);
  assert.equal(store.length,500);
});
