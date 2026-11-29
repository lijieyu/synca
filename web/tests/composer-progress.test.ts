import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transferProgress} from '../src/utils/transferProgress.ts';
test('distinguishes bytes uploaded from server confirmation without fake text percentages',()=>{
 assert.deepEqual(transferProgress(false,null),{phase:'idle',percent:null});
 assert.deepEqual(transferProgress(true,null),{phase:'sending',percent:null});
 assert.deepEqual(transferProgress(true,.456),{phase:'uploading',percent:46});
 assert.deepEqual(transferProgress(true,.999),{phase:'uploading',percent:99});
 assert.deepEqual(transferProgress(true,1),{phase:'confirming',percent:100});
 assert.deepEqual(transferProgress(true,2),{phase:'confirming',percent:100});
 assert.deepEqual(transferProgress(true,-1),{phase:'uploading',percent:0});
 assert.deepEqual(transferProgress(true,NaN),{phase:'sending',percent:null});
});
