import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchOverlayTop} from '../src/utils/searchOverlayPlacement.ts';
const viewport={top:100,bottom:600};
const overlay={top:108,bottom:156,left:500,right:750};
test('first-line match stays visible when scrollTop cannot move above zero',()=>{
 assert.equal(searchOverlayTop({top:124,bottom:151,left:600,right:690},overlay,viewport),59);
});
test('default upper-right position remains when match does not intersect',()=>{
 assert.equal(searchOverlayTop({top:124,bottom:151,left:100,right:490},overlay,viewport),null);
 assert.equal(searchOverlayTop({top:200,bottom:227,left:600,right:690},overlay,viewport),null);
});
test('fallback stays inside short viewport and chooses space above a lower match',()=>{
 assert.equal(searchOverlayTop({top:180,bottom:207,left:600,right:690},{...overlay,top:170,bottom:218},{top:100,bottom:220}),24);
});
