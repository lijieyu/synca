import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultShortcuts, matchShortcut, normalizeShortcutInput } from '../src/utils/appShortcuts.ts';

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
