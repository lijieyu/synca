import * as policy from '../src/utils/appShortcuts.ts';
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
  assert.equal(readShortcuts({...config, search:'+F9'}, 'web'), null);
  assert.equal(readShortcuts({...config, extra:'F8'}, 'web'), null);
  assert.deepEqual(readShortcuts({...config, search:null}, 'web'), {...config,search:null});
});

function lockManager() {
  const tails = new Map();
  return { request(name, use) {
    const task = (tails.get(name) ?? Promise.resolve()).then(use);
    tails.set(name, task.catch(() => {}));
    return task;
  } };
}

test('Web settings survive a new read, support unassign and reset, and surface storage failures', async () => {
  const locks = lockManager();
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key,value); } };
  assert.deepEqual(readWebShortcuts(storage), defaultShortcuts('web'));
  assert.deepEqual(await saveWebShortcut(storage, 'search', 'F8', locks), {config:{...defaultShortcuts('web'),search:'F8'}});
  assert.equal(readWebShortcuts(storage).search, 'F8');
  assert.deepEqual(await saveWebShortcut(storage, 'search', null, locks), {config:{...defaultShortcuts('web'),search:null}});
  assert.equal(readWebShortcuts(storage).search, null);
  assert.deepEqual(await saveWebShortcut(storage, null, null, locks), {config:defaultShortcuts('web')});
  values.set(WEB_SHORTCUTS_KEY, '{broken');
  assert.deepEqual(readWebShortcuts(storage), defaultShortcuts('web'));
  assert.deepEqual(await saveWebShortcut({...storage,setItem:()=>{throw Error('disabled');}}, 'search', 'F8', locks), {error:'save'});
});

test('Mac Firefox Option uses physical shortcut codes while genuine Windows/Linux AltGr is ignored', () => {
  const config = defaultShortcuts('web');
  for (const [code, key, action] of [['KeyS', 'Í', 'search'], ['KeyR', 'Â', 'sync'], ['Comma', '¯', 'settings']]) {
    const event = {code, key, altKey:true, ctrlKey:false, shiftKey:true, metaKey:false,
      getModifierState: modifier => modifier === 'AltGraph'};
    const mac = policy.normalizeShortcutInput(event, true);
    assert.equal(matchShortcut(config, mac), action);
    assert.equal(policy.ignoresShortcutInput(mac), false);
    assert.equal(shortcutForKey(mac), config[action]);
    const other = policy.normalizeShortcutInput(event, false);
    assert.equal(matchShortcut(config, other), undefined);
    assert.equal(policy.ignoresShortcutInput(other), true);
  }
});

test('overlapping tabs preserve disjoint changes and enforce duplicate checks under the same lock', async () => {
  for (const [otherChord, expectedSync] of [['F9', 'F9'], ['F8', 'Alt+Shift+KeyR']]) {
    const locks = lockManager();
    let raw = null, competing;
    const storage = { getItem: () => raw, setItem: (_key, value) => { raw = value; } };
    const firstTab = { ...storage, getItem: () => {
      const current = raw;
      competing = saveWebShortcut(storage, 'sync', otherChord, locks);
      return current;
    } };
    const first = await saveWebShortcut(firstTab, 'search', 'F8', locks);
    assert.equal(first.config?.search, 'F8');
    const second = await competing;
    assert.equal(second.error ?? second.config.sync, otherChord === 'F8' ? 'duplicate' : 'F9');
    assert.equal(readWebShortcuts(storage).search, 'F8');
    assert.equal(readWebShortcuts(storage).sync, expectedSync);
  }
});
