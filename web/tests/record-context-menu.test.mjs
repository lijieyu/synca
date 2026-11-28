import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextRecordMenuItem } from '../src/utils/recordContextMenu.ts';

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
