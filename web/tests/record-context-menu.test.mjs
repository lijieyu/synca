import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextRecordMenuItem, recordSubmenuPosition } from '../src/utils/recordContextMenu.ts';

const items = [
  { id: 'edit', enabled: false },
  { id: 'copyRecord' },
  null,
  { id: 'category' },
  { id: 'delete' },
];

test('record menu arrows skip disabled actions and separators and wrap at either end', () => {
  assert.equal(nextRecordMenuItem(items, 'delete', 'ArrowDown'), 'copyRecord');
  assert.equal(nextRecordMenuItem(items, 'copyRecord', 'ArrowUp'), 'delete');
  assert.equal(nextRecordMenuItem(items, 'copyRecord', 'ArrowDown'), 'category');
});

test('record menu Home and End reach the first and last available actions', () => {
  assert.equal(nextRecordMenuItem(items, 'category', 'Home'), 'copyRecord');
  assert.equal(nextRecordMenuItem(items, 'category', 'End'), 'delete');
});

test('cascading submenu stays adjacent, flips left and fits bottom viewport', () => {
  const size = {width:224,height:300}, viewport={width:1000,height:600};
  assert.deepEqual(recordSubmenuPosition({left:100,right:324,top:90},size,viewport),{left:323,top:90});
  assert.deepEqual(recordSubmenuPosition({left:768,right:992,top:500},size,viewport),{left:545,top:292});
  assert.deepEqual(recordSubmenuPosition({left:164,right:312,top:100},{width:148,height:300},{width:320,height:400}),{left:17,top:92});
});
