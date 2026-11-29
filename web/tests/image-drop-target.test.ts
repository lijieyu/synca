import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imageRowDrop} from '../src/utils/imageDropTarget.ts';
const row={top:100,bottom:300,left:20,right:780};
test('row head and tail prioritize inline insertion even close to image top and bottom',()=>{
 for(const point of [{x:18,y:101},{x:785,y:299},{x:400,y:105}])assert.deepEqual(imageRowDrop([row],point),{row:0,mode:'inside'});
});
test('only actual outside-row whitespace makes a new row, not an image edge band',()=>{
 assert.deepEqual(imageRowDrop([row],{x:50,y:95}),{row:0,mode:'before'});
 assert.deepEqual(imageRowDrop([row],{x:50,y:307}),{row:0,mode:'after'});
 assert.equal(imageRowDrop([row],{x:50,y:70}),null);
});
test('between two rows choose closest outside edge and inside always wins',()=>{
 const rows=[row,{...row,top:312,bottom:500}];
 assert.deepEqual(imageRowDrop(rows,{x:200,y:308}),{row:1,mode:'before'});
 assert.deepEqual(imageRowDrop(rows,{x:200,y:313}),{row:1,mode:'inside'});
});
