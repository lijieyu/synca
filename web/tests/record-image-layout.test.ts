import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordImageLayout} from '../src/utils/recordImageLayout.ts';
test('shrinks the entire row proportionally before wrapping',()=>{
 const rows=recordImageLayout([200,200,200,200],760,8);
 assert.equal(rows.length,1);assert.deepEqual(rows[0],[184,184,184,184]);
 const mixed=recordImageLayout([200,300,200],600,8)[0];
 assert.equal(mixed.length,3);assert.ok(Math.abs(mixed[0]/mixed[1]-2/3)<.00001);
});
test('wraps only when another image would cross the 128px minimum',()=>{
 const rows=recordImageLayout(Array(6).fill(200),760,8);
 assert.deepEqual(rows.map(r=>r.length),[5,1]);assert.equal(rows[0][0],145.6);assert.equal(rows[1][0],145.6);
 assert.deepEqual(recordImageLayout([200,200,200],360,6).map(r=>r.length),[2,1]);
});
test('preserves small originals and handles narrow containers and invalid dimensions',()=>{
 assert.deepEqual(recordImageLayout([80],760,8),[[80]]);
 assert.deepEqual(recordImageLayout([200],100,8),[[100]]);
 assert.deepEqual(recordImageLayout([],760,8),[]);
 assert.deepEqual(recordImageLayout([NaN,0],400,8),[[160,160]]);
});

test("sparse last row keeps the same scale instead of enlarging portraits",()=>{
 const rows=recordImageLayout(Array(8).fill(207.69),760,8);
 assert.deepEqual(rows.map(row=>row.length),[5,3]);
 assert.equal(rows[0][0],rows[1][0]);
});
