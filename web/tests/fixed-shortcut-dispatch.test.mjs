import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as policy from '../src/utils/appShortcuts.ts';

function fixture(desktop, platform = 'MacIntel') {
  const listeners = new Map(), native = new Map(), effects = [];
  const window = {
    ...(desktop ? {syncaDesktop:{platform:'macOS',fixedAppShortcuts:true,subscribe:(name,fn)=>{native.set(name,fn);return()=>native.delete(name);}}}:{}),
    addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),
  };
  const document = {activeElement:null,hasFocus:()=>true,visibilityState:'visible',querySelectorAll:()=>[],querySelector:()=>null};
  const box = {exports:{},window,document,navigator:{platform},require:id=>id==='react'
    ? {useSyncExternalStore:(_subscribe,get)=>get(),useRef:value=>({current:value}),useEffect:fn=>effects.push(fn),useLayoutEffect:fn=>fn()}:policy};
  const source=fs.readFileSync(new URL('../src/hooks/useAppShortcuts.ts',import.meta.url),'utf8');
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,box);
  const cleanup=[];
  return {document,native,config:box.exports.useShortcutPreferences().config,
    mount(commands){box.exports.useShortcutCommands(commands);effects.forEach(fn=>cleanup.push(fn()));},
    unmount(){cleanup.forEach(fn=>fn?.());},
    emit(name){listeners.get(name)?.();},
    key(key,extra={}) {
      const event={key,code:'Key'+key.toUpperCase(),metaKey:true,ctrlKey:false,altKey:false,shiftKey:false,repeat:false,
        getModifierState:()=>false,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};
      listeners.get('keydown')?.(event);return event.defaultPrevented;
    },
  };
}

test('non-Mac Web handles partial keyboard events without swallowing AltGraph input', () => {
  const h = fixture(false, 'Win32');
  let searches = 0;
  h.mount({search: () => { searches++; return true; }});
  const ctrl = {metaKey:false, ctrlKey:true};
  assert.equal(h.key('f', {...ctrl, getModifierState:undefined}), true);
  assert.equal(h.key('f', {...ctrl, getModifierState:false, isComposing:true}), false);
  assert.equal(h.key('f', {...ctrl, getModifierState:name => name === 'AltGraph'}), false);
  assert.equal(searches, 1);
  h.unmount();
});

test('Web modal and empty-scope guards still consume reload/clear chords; IME is left alone',()=>{
  const h=fixture(false),calls=[];
  h.mount({sync:()=>{calls.push('guard');return false;},'clear-completed':()=>false,search:()=>{calls.push('search');return true;}});
  assert.equal(h.key('r'),true);assert.deepEqual(calls,['guard']);
  assert.equal(h.key('Backspace',{code:'Backspace',shiftKey:true}),true);
  h.emit('compositionstart');assert.equal(h.key('f'),false);
  h.emit('compositionend');assert.equal(h.key('f',{isComposing:true}),false);
  assert.equal(h.key('f',{keyCode:229}),false);
  assert.equal(h.key('f'),true);assert.deepEqual(calls,['guard','search']);
  h.unmount();assert.equal(h.key('f'),false);
});

test('desktop keydown is native-owned and each subscribed menu command invokes once with focus guards',()=>{
  const h=fixture(true),calls=[];
  h.mount({search:()=>{calls.push('search');return true;}});
  assert.equal(h.key('f'),false);assert.deepEqual(calls,[]);
  h.native.get('search')();assert.deepEqual(calls,['search']);
  h.emit('compositionstart');h.native.get('search')();assert.deepEqual(calls,['search']);
  h.emit('compositionend');h.document.visibilityState='hidden';h.native.get('search')();assert.deepEqual(calls,['search']);
  h.unmount();assert.equal(h.native.size,0);
});
