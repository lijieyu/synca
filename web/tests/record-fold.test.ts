import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordFoldHeight, captionFoldHeight} from '../src/utils/recordFold.ts';
test('text and mixed defaults reserve a complete first image row',()=>{
 assert.equal(recordFoldHeight('text',900,[]),450);
 assert.equal(recordFoldHeight('images',1200,[{top:0,bottom:450},{top:460,bottom:910}]),null);
 assert.equal(captionFoldHeight(450),213);
 assert.equal(recordFoldHeight('mixed',1100,[{top:225,bottom:675},{top:683,bottom:850}]),675);
 assert.equal(recordFoldHeight('mixed',1100,[{top:300,bottom:750}]),750);
 assert.equal(recordFoldHeight('mixed',1100,[{top:100,bottom:400},{top:408,bottom:800}]),400);
 assert.equal(recordFoldHeight('text',449,[]),null);
});
