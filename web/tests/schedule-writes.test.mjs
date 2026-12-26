import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleWrites } from '../src/utils/scheduleWrites.ts';

function scenario() {
  const calls=[], visible=[], confirmed=[];
  const queue=scheduleWrites(patch=>{
    const call=Promise.withResolvers();
    calls.push({patch,...call});
    return call.promise;
  }, data=>confirmed.push(data), (patch,error)=>visible.push({patch,error}));
  return {queue, calls, confirmed, visible};
}
test('keeps latest range, week settings, badge and AI choices, including a toggle back',async()=>{
  const {queue,calls,confirmed,visible}=scenario();
  const first=queue.change({range:'today'});
  queue.change({range:'tomorrow'});
  queue.change({range:'week',friday:true,china:true});
  queue.change({scheduleBadge:true,smart:true});
  queue.change({smart:false});
  assert.equal(calls.length,1);
  const expected={range:'week',friday:true,china:true,scheduleBadge:true,smart:false};
  assert.deepEqual(visible.at(-1).patch,expected);
  calls[0].resolve({range:'today'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls[1].patch,expected);
  calls[1].resolve(expected);
  await first;
  assert.deepEqual(confirmed.at(-1),expected);
  assert.deepEqual(visible.at(-1),{patch:{},error:false});
});
test('after an error, restores the last confirmed values and commits other pending edits',async()=>{
  const {queue,calls,confirmed,visible}=scenario();
  const first=queue.change({smart:true});
  queue.change({range:'today'});
  calls[0].reject(new Error('offline'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(visible.at(-1),{patch:{range:'today'},error:true});
  calls[1].resolve({range:'today',smart:false});
  await first;
  assert.equal(visible.at(-1).error,true);
  assert.deepEqual(confirmed,[{range:'today',smart:false}]);
  const retry=queue.change({smart:true});
  calls[2].resolve({range:'today',smart:true});
  await retry;
  assert.equal(visible.at(-1).error,false);
});
test('does not send queued changes or apply late replies after an account switch',async()=>{
  const {queue,calls,confirmed}=scenario();
  const first=queue.change({range:'today'});
  queue.change({smart:true});
  queue.cancel();
  calls[0].resolve({range:'today'});
  await first;
  assert.deepEqual(confirmed,[]);
  assert.equal(calls.length,1);
});
