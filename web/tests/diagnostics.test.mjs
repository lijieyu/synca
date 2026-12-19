import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeDiagnosticEvent, createDiagnosticBudget } from '../src/diagnostics/privacy.ts';
import { BrowserClient, defaultStackParser } from '@sentry/react';

test('reports stack location without note text, request, identity or local variables', () => {
  const result = sanitizeDiagnosticEvent({ event_id:'abc', message:'private note', user:{email:'secret'}, request:{url:'https://example.com/?token=secret'}, extra:{note:'secret'}, breadcrumbs:[{message:'secret'}], contexts:{secret:'secret'}, exception:{values:[{type:'TypeError',value:'private note',stacktrace:{frames:[{filename:'https://synca.example/assets/index-ABC.js?token=secret',function:'render',lineno:42,colno:5,vars:{secret:'secret'},pre_context:['secret']}]}}]} });
  const json = JSON.stringify(result);
  assert.ok(!json.includes('secret'));
  assert.ok(!json.includes('private note'));
  assert.equal(result.exception.values[0].stacktrace.frames[0].lineno, 42);
  assert.equal(result.exception.values[0].stacktrace.frames[0].filename, 'https://synca.example/assets/index-ABC.js');
});
test('removes arbitrary exception names, paths and values', () => {
  const result = sanitizeDiagnosticEvent({exception:{values:[{type:'my note text', value:'abc', stacktrace:{frames:[{filename:'/Users/jieyu/private.txt', function:'user content'}]}}]}});
  assert.equal(result.exception.values[0].type, 'Error');
  assert.equal(result.exception.values[0].value, '[redacted]');
  assert.deepEqual(result.exception.values[0].stacktrace.frames[0], {});
});
test('desktop asset paths do not reveal user folders', () => {
  const result = sanitizeDiagnosticEvent({ exception:{values:[{type:'Error',stacktrace:{frames:[{filename:'file:///Users/private/Synca.app/renderer/assets/index-ABC.js'}]}}]} });
  assert.equal(result.exception.values[0].stacktrace.frames[0].filename, 'app:///assets/index-ABC.js');
});
test('drops non-exception events; limits repeated events without persistence', () => {
  assert.equal(sanitizeDiagnosticEvent({message:'private'}), null);
  const accept = createDiagnosticBudget();
  for (let i=0;i<10;i++) assert.equal(accept(0), true);
  assert.equal(accept(100), false);
  assert.equal(accept(60000), true);
});
test('real SDK envelope applies privacy projection before transport', async () => {
  const envelopes = [];
  const client = new BrowserClient({ dsn:'https://public@example.invalid/1', integrations:[], stackParser:defaultStackParser,
    transport:() => ({send:async envelope => {envelopes.push(envelope); return {statusCode:200};},flush:async () => true}),
    beforeSend:sanitizeDiagnosticEvent,
  });
  client.init();
  client.captureEvent({message:'secret note',user:{email:'secret@example.com'},exception:{values:[{type:'TypeError',value:'secret note',stacktrace:{frames:[{filename:'https://synca.example/assets/index-ABC.js',lineno:42,colno:5}]}}]}});
  assert.equal(await client.flush(1000), true);
  assert.equal(envelopes.length, 1);
  const encoded = JSON.stringify(envelopes);
  assert.ok(!encoded.includes('secret'));
  assert.ok(encoded.includes('index-ABC.js'));
  await client.close();
});

test('distinguishes opaque browser errors without exposing their messages', () => {
  const make = value => sanitizeDiagnosticEvent({exception:{values:[{type:'Error',value,
    mechanism:{type:'auto.browser.global_handlers.onerror',handled:false},
    stacktrace:{frames:[{filename:'https://synca.example/private-note',lineno:0,colno:0}]}}]}});
  const opaque = make('Script error.');
  assert.equal(opaque.tags.diagnostic_kind, 'opaque-script-error');
  assert.equal(opaque.tags.diagnostic_stack, 'unavailable');
  assert.equal(opaque.exception.values[0].mechanism.type, 'auto.browser.global_handlers.onerror');
  assert.equal(make('ResizeObserver loop completed with undelivered notifications.').tags.diagnostic_kind, 'resize-observer-loop');
  assert.equal(make('my secret note').tags.diagnostic_kind, 'unclassified');
  assert.ok(!JSON.stringify(make('my secret note')).includes('my secret note'));
});

test('diagnostic classification uses exact signatures and preserves usable app frames', () => {
  const result = sanitizeDiagnosticEvent({exception:{values:[{type:'TypeError', value:'Script error. private text',
    mechanism:{type:'private custom mechanism',handled:false},
    stacktrace:{frames:[{filename:'https://synca.example/assets/index-ABC.js',lineno:42,colno:5}]}}]}});
  assert.equal(result.tags.diagnostic_kind, 'unclassified');
  assert.equal(result.tags.diagnostic_stack, 'app-location');
  assert.equal(result.exception.values[0].mechanism.type, 'generic');
  assert.equal(result.exception.values[0].stacktrace.frames[0].lineno, 42);
});

test('SDK error conversion reproduces a zero-location event for distinct browser errors', async () => {
  const { _enhanceEventWithInitialFrame } = await import('../node_modules/@sentry/browser/build/npm/esm/dev/integrations/globalhandlers.js');
  const { eventFromUnknownInput } = await import('../node_modules/@sentry/browser/build/npm/esm/dev/eventbuilder.js');
  const convert = message => _enhanceEventWithInitialFrame(eventFromUnknownInput(defaultStackParser, message), 'https://synca.example/', 0, 0);
  const opaque = sanitizeDiagnosticEvent(convert('Script error.'));
  const resize = sanitizeDiagnosticEvent(convert('ResizeObserver loop completed with undelivered notifications.'));
  assert.deepEqual(opaque.exception, resize.exception);
  assert.notEqual(opaque.tags.diagnostic_kind, resize.tags.diagnostic_kind);
  assert.equal(opaque.tags.diagnostic_stack, 'unavailable');
});
test('Apple SDK uses anonymous CORS and reports only the fixed SDK classification', async t => {
  const {loadApple} = await import('../src/auth/apple.ts');
  let script;
  t.after(() => {delete globalThis.document; delete globalThis.window;});
  globalThis.window = {setTimeout};
  globalThis.document = {createElement: () => ({}), head:{appendChild: node => {script=node;}}};
  const loaded = loadApple();
  window.AppleID = {auth:{}};
  script.onload();
  assert.equal(await loaded, window.AppleID);
  assert.equal(script.crossOrigin, 'anonymous');
  const classify = filename => sanitizeDiagnosticEvent({exception:{values:[{type:'Error',value:'private',stacktrace:{frames:[{filename,lineno:1}]}}]}});
  const event = classify(script.src+'?private=1');
  assert.equal(event.tags.diagnostic_kind,'apple-sdk-frame');
  assert.ok(!JSON.stringify(event).includes('private'));
  assert.equal(classify(script.src.replace('apple.com','apple.com.invalid')).tags.diagnostic_kind,'unclassified');
});
