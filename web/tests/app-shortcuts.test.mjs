import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changeShortcut, defaultShortcuts, matchShortcut, readShortcuts, shortcutForKey,
} from '../src/utils/appShortcuts.ts';
import { readWebShortcuts, saveWebShortcut, WEB_SHORTCUTS_KEY } from '../src/utils/webShortcutPreferences.ts';

const keys = (code, key, mods = {}) => ({
  code, key, alt: false, control: false, meta: false, shift: false, ...mods,
});

test('Web commands use the physical Alt chord and leave browser find and reload alone', () => {
  const config = defaultShortcuts('web');
  assert.equal(matchShortcut(config, keys('KeyS', 'Í', {alt:true,shift:true})), 'search');
  assert.equal(matchShortcut(config, keys('KeyR', 'Â', {alt:true,shift:true})), 'sync');
  assert.equal(matchShortcut(config, keys('Comma', '¯', {alt:true,shift:true})), 'settings');
  for (const mods of [{meta:true},{control:true}]) {
    assert.equal(matchShortcut(config, keys('KeyF','f',mods)), undefined);
    assert.equal(matchShortcut(config, keys('KeyR','r',mods)), undefined);
  }
  assert.equal(config['clear-completed'], null);
});

test('Electron defaults preserve native platform chords', () => {
  assert.deepEqual(defaultShortcuts('mac'), {
    search:'Meta+KeyF', sync:'Meta+KeyR', settings:'Meta+Comma', 'clear-completed':'Shift+Meta+Backspace',
  });
  assert.deepEqual(defaultShortcuts('windows'), {
    search:'Control+KeyF', sync:'Control+KeyR', settings:'Control+Comma', 'clear-completed':'Control+Shift+Delete',
  });
});

test('recording rejects modifier-only, browser, OS and editor shortcuts', () => {
  const config = defaultShortcuts('web');
  const attempt = (code, key, mods) =>
    changeShortcut(config, 'web', 'search', shortcutForKey(keys(code,key,mods)));
  assert.deepEqual(attempt('ShiftLeft','Shift',{shift:true}), {error:'modifier'});
  assert.deepEqual(attempt('KeyF','f',{meta:true}), {error:'browser'});
  assert.deepEqual(attempt('KeyR','r',{control:true}), {error:'browser'});
  assert.deepEqual(attempt('F5','F5',{}), {error:'browser'});
  assert.deepEqual(attempt('KeyC','c',{control:true}), {error:'editing'});
  assert.deepEqual(attempt('KeyI','i',{meta:true,shift:true}), {error:'editing'});
  assert.deepEqual(attempt('KeyW','w',{meta:true}), {error:'system'});
  assert.deepEqual(attempt('KeyR','Â',{alt:true,shift:true}), {error:'duplicate'});
  assert.deepEqual(attempt('F8','F8',{}), {config:{...config,search:'F8'}});
});

test('repeat, composition and AltGraph never match', () => {
  const config = defaultShortcuts('web');
  for (const flags of [{repeat:true},{composing:true},{altGraph:true}]) {
    assert.equal(matchShortcut(config, keys('KeyS','Í',{alt:true,shift:true,...flags})), undefined);
  }
  assert.equal(matchShortcut(config, keys('KeyS','Dead',{alt:true,shift:true})), undefined);
});

test('configuration loading rejects invalid, duplicate and platform-conflicting data', () => {
  const config = defaultShortcuts('web');
  assert.equal(readShortcuts({...config, settings:config.search}, 'web'), null);
  assert.equal(readShortcuts({...config, search:'Control+KeyF'}, 'web'), null);
  assert.equal(readShortcuts({...config, extra:'F8'}, 'web'), null);
  assert.deepEqual(readShortcuts({...config, search:null}, 'web'), {...config,search:null});
});

test('Web settings survive a new read, support unassign and reset, and surface storage failures', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key,value); } };
  assert.deepEqual(readWebShortcuts(storage), defaultShortcuts('web'));
  assert.deepEqual(saveWebShortcut(storage, 'search', 'F8'), {config:{...defaultShortcuts('web'),search:'F8'}});
  assert.equal(readWebShortcuts(storage).search, 'F8');
  assert.deepEqual(saveWebShortcut(storage, 'search', null), {config:{...defaultShortcuts('web'),search:null}});
  assert.equal(readWebShortcuts(storage).search, null);
  assert.deepEqual(saveWebShortcut(storage, null, null), {config:defaultShortcuts('web')});
  values.set(WEB_SHORTCUTS_KEY, '{broken');
  assert.deepEqual(readWebShortcuts(storage), defaultShortcuts('web'));
  assert.deepEqual(saveWebShortcut({...storage,setItem:()=>{throw Error('disabled');}}, 'search', 'F8'), {error:'save'});
});
