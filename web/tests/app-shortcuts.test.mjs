import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeShortcut, defaultShortcuts, matchShortcut, normalizeShortcutInput, readShortcuts } from '../src/utils/appShortcuts.ts';

const keys = (code, key, mods = {}) => ({code, key, alt:false, control:false, meta:false, shift:false, ...mods});
for (const platform of ['mac','windows']) {
  const mac = platform === 'mac', config = defaultShortcuts(platform), primary = mac ? {meta:true} : {control:true};
  test(`${platform} fixed commands use original platform bindings for Web and desktop`, () => {
    for (const [code,key,command,extra] of [
      ['KeyF','f','search',{}],['KeyR','r','sync',{}],['Comma',',','settings',{}],
      [mac?'Backspace':'Delete',mac?'Backspace':'Delete','clear-completed',{shift:true}],
    ]) assert.equal(matchShortcut(config, keys(code,key,{...primary,...extra})),command);
    assert.equal(matchShortcut(config,keys('KeyR','r',{alt:true,shift:true})),undefined);
    assert.equal(matchShortcut(config,keys('KeyF','f',{...primary,shift:true})),undefined);
  });
  test(`${platform} repeats, composition, dead keys and AltGraph cannot dispatch`, () => {
    for (const flags of [{repeat:true},{composing:true},{altGraph:true}])
      assert.equal(matchShortcut(config,keys('KeyF','f',{...primary,...flags})),undefined);
    assert.equal(matchShortcut(config,keys('KeyF','Dead',primary)),undefined);
    assert.equal(matchShortcut(config,keys('KeyF','Process',primary)),undefined);
    const input = normalizeShortcutInput({code:'KeyF',key:'f',ctrlKey:!mac,metaKey:mac,keyCode:229,getModifierState:()=>false},mac);
    assert.equal(matchShortcut(config,input),undefined);
  });
}

for (const [platform, allowed, protectedKeys] of [
  ['mac', ['Shift+Meta+KeyL', 'Control+Shift+KeyQ', 'Alt+Meta+KeyK', 'Alt+KeyD', 'F2', 'Shift+F10'], {
    system: ['Meta+KeyQ', 'Meta+KeyW', 'Alt+Meta+KeyH', 'Meta+Tab', 'Control+Meta+KeyQ', 'Meta+Space', 'Control+Alt+Space', 'Shift+Meta+Digit4'],
    editing: ['Meta+KeyC', 'Meta+KeyV', 'Shift+Meta+KeyZ', 'Meta+KeyS', 'Control+KeyH', 'Alt+Backspace'],
    browser: ['Meta+Digit0', 'Control+Meta+KeyF'],
  }],
  ['windows', ['Control+Shift+KeyQ', 'Control+Shift+KeyL', 'Control+Alt+KeyK', 'Alt+KeyD', 'F2', 'Control+Shift+F10'], {
    system: ['Alt+F4', 'Alt+Tab', 'Alt+Shift+Tab', 'Control+Alt+Delete', 'Control+Space', 'Meta+KeyL', 'F10'],
    editing: ['Control+KeyC', 'Control+KeyV', 'Control+Shift+KeyZ', 'Control+KeyS', 'Control+Backspace'],
    browser: ['Control+Digit0', 'F11'],
  }],
]) {
  test(`${platform} accepts useful modified combinations instead of blocking whole letter families`, () => {
    for (const chord of allowed) {
      const result = changeShortcut(defaultShortcuts(platform), platform, 'search', chord);
      assert.ok(result.config, `${chord}: ${result.error}`);
      assert.equal(result.config.search, chord);
      assert.deepEqual(readShortcuts(JSON.parse(JSON.stringify(result.config)), platform), result.config);
    }
  });
  test(`${platform} preserves concrete system, editing, and window actions`, () => {
    for (const [error, chords] of Object.entries(protectedKeys)) for (const chord of chords) {
      assert.deepEqual(changeShortcut(defaultShortcuts(platform), platform, 'search', chord), { error }, chord);
    }
  });
  test(`${platform} leaves the enabled note editor formatting shortcuts available`, () => {
    // StarterKit marks, blockquote and lists, plus our extended CodeBlock.
    const mod = platform === 'mac' ? 'Meta' : 'Control';
    const shift = platform === 'mac' ? 'Shift+Meta' : 'Control+Shift';
    const alt = platform === 'mac' ? 'Alt+Meta' : 'Control+Alt';
    const chords = [`${mod}+KeyE`, ...['KeyS', 'KeyB', 'KeyI', 'KeyU', 'Digit7', 'Digit8'].map(key => `${shift}+${key}`),
      ...['Digit0', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'KeyC'].map(key => `${alt}+${key}`)];
    for (const chord of chords)
      assert.deepEqual(changeShortcut(defaultShortcuts(platform), platform, 'search', chord), { error: 'editing' }, chord);
  });
}
