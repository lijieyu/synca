import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, safeIssue, safeEvent, previousDay } from './inspect.mjs';

const config = { token: 'private', org: 'synca', projects: ['100'], environment: 'production', start: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z' };
test('missing configuration reports unavailable without network', async () => {
  const result = await inspect({}, () => { throw Error('must not fetch'); });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.issues, undefined);
});
test('project and time boundaries are required', async () => {
  for (const override of [{ projects: [] }, { start: 'bad' }, { end: config.start }, { environment: '' }]) {
    assert.equal((await inspect({ ...config, ...override })).status, 'unavailable');
  }
});
test('uses scoped requests, follows pagination, never prints token or issue title', async () => {
  const calls = [];
  const result = await inspect(config, async (url, options) => {
    calls.push(new URL(url));
    assert.equal(options.headers.Authorization, 'Bearer private');
    return new Response(JSON.stringify([{ id: String(calls.length), title: 'user private text', count: '12', status: 'unresolved', project: { id: '100', slug: 'web' } }]), { headers: calls.length === 1 ? { Link: '<https://sentry.io/api/0/organizations/synca/issues/?cursor=next>; rel="next"; results="true"; cursor="next"' } : {} });
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.issues.length, 2);
  for (const url of calls) {
    assert.equal(url.searchParams.get('project'), '100');
    assert.equal(url.searchParams.get('start'), config.start);
    assert.equal(url.searchParams.get('query'), 'environment:production');
    assert.equal(url.searchParams.has('environment'), false);
  }
  assert.equal(calls[1].searchParams.get('cursor'), 'next');
  assert.ok(!JSON.stringify(result).includes('private'));
});
test('401, rate limit and invalid responses are unavailable, not zero issues', async () => {
  for (const status of [401, 429, 500]) {
    const result = await inspect(config, async () => new Response('secret', { status }));
    assert.equal(result.status, 'unavailable');
    assert.ok(!JSON.stringify(result).includes('secret'));
  }
  assert.equal((await inspect(config, async () => new Response('{}'))).status, 'unavailable');
});
test('safe evidence strips payloads, identity, messages and local paths', () => {
  assert.deepEqual(safeIssue({ id:'1', title:'secret', user:{email:'private'}, count:'3' }), { id:'1', lifetimeEvents:'3' });
  const event = safeEvent({ eventID:'abc', message:'secret', user:{email:'secret'}, entries:[{type:'exception',data:{values:[{type:'TypeError',value:'secret',stacktrace:{frames:[{filename:'/Users/private/app.js',function:'render',lineNo:42,vars:{password:'secret'},context:['secret']} ]}}]}}] });
  assert.ok(!JSON.stringify(event).includes('secret'));
  assert.ok(!JSON.stringify(event).includes('/Users/'));
  assert.equal(event.exceptions[0].frames[0].file, 'app.js');
});
test('calendar range is the previous complete Beijing day', () => {
  assert.deepEqual(previousDay(new Date('2026-12-03T02:00:00Z')), {start:'2026-12-01T16:00:00.000Z',end:'2026-12-02T16:00:00.000Z'});
});
test('partial pagination and cross-project data cannot produce a clean report', async () => {
  let count = 0;
  const result = await inspect(config, async () => {
    if (++count === 2) return new Response('', {status:429});
    return new Response(JSON.stringify([{id:'1',project:{id:'100',slug:'web'}}]), {headers:{Link:'<https://attacker.example>; rel="next"; results="true"; cursor="next"'}});
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.reason, 'http_429');
  assert.equal((await inspect(config, async () => new Response(JSON.stringify([{id:'1',project:{slug:'other'}}])))).reason, 'unexpected_project');
});
test('selected issue evidence keeps the same environment and time window', async () => {
  let requests = 0;
  const report = await inspect({...config,issueId:'1'}, async url => {
    if (++requests === 1) return new Response(JSON.stringify([{id:'1',project:{id:'100',slug:'web'}}]));
    assert.equal(url.pathname, '/api/0/organizations/synca/issues/1/events/latest/');
    assert.equal(url.searchParams.get('environment'), 'production');
    assert.equal(url.searchParams.get('start'), config.start);
    assert.equal(url.searchParams.get('end'), config.end);
    return new Response(JSON.stringify({eventID:'sample'}));
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.latestEvent.id, 'sample');
});

test('native evidence preserves symbolication coordinates and only approved process tags',()=>{
 const result=safeEvent({tags:[{key:'surface',value:'ios-native'},{key:'reason',value:'oom'},{key:'email',value:'private'}],debugMeta:{images:[{debug_id:'12345678-1234-1234-1234-123456789012',image_addr:'0x100000000',image_size:1024,code_file:'/Users/private/app'}]},entries:[{type:'exception',data:{values:[{type:'EXC_BAD_ACCESS',stacktrace:{frames:[{instructionAddr:'0x100000abc',imageAddr:'0x100000000',symbolAddr:'secret',vars:{secret:'private'}}]}}]}}]});
 assert.deepEqual(result.tags,{surface:'ios-native',reason:'oom'});
 assert.equal(result.debugImages[0].address,'0x100000000');
 assert.equal(result.exceptions[0].frames[0].instructionAddress,'0x100000abc');
 assert.equal(result.exceptions[0].frames[0].symbolAddress,undefined);
 assert.ok(!JSON.stringify(result).includes('private'));
});

test('reads native debug images from the actual Sentry issue-event entry shape',()=>{
 const result=safeEvent({entries:[{type:'debugmeta',data:{images:[{debug_id:'ca977169-d8b9-3fa8-849b-0f5e9ab25dde',image_addr:'0x102f40000',image_size:4096,code_file:'/private/user/app',candidates:[{location:'private'}]}]}}]});
 assert.deepEqual(result.debugImages,[{id:'ca977169-d8b9-3fa8-849b-0f5e9ab25dde',address:'0x102f40000',size:4096}]);
 assert.ok(!JSON.stringify(result).includes('private'));
});

test('Mac native and interrupted runs retain build and distinct classifications without content',()=>{
 const event=safeEvent({dist:'162.99',tags:[{key:'surface',value:'desktop-native'},{key:'kind',value:'native-crash'},{key:'email',value:'private'}],entries:[]});
 assert.equal(event.build,'162.99');assert.equal(event.tags.surface,'desktop-native');assert.equal(event.tags.kind,'native-crash');assert.ok(!JSON.stringify(event).includes('private'));
 const interrupted=safeEvent({tags:[{key:'surface',value:'desktop-main'},{key:'kind',value:'previous-run-interrupted'},{key:'reason',value:'unknown'}]});
 assert.equal(interrupted.tags.kind,'previous-run-interrupted');assert.equal(interrupted.tags.reason,'unknown');
});
test('organization project filter rejects slugs before making a misleading 404 request',async()=>{
 let called=false;const result=await inspect({...config,projects:['javascript-react']},async()=>{called=true;return new Response('[]');});
 assert.equal(called,false);assert.equal(result.reason,'missing_or_invalid_configuration');
});

test('inspection retains only fixed diagnostic classes for future root-cause checks', () => {
  const exception = safeEvent({entries:[{type:'exception',data:{values:[{type:'Error',mechanism:{type:'auto.browser.global_handlers.onerror'}}]}}]});
  assert.equal(exception.exceptions[0].mechanism, 'auto.browser.global_handlers.onerror');
  const event = safeEvent({tags:[
    {key:'diagnostic_kind',value:'opaque-script-error'},
    {key:'diagnostic_stack',value:'unavailable'},
    {key:'private',value:'secret'},
  ]});
  assert.deepEqual(event.tags, {diagnostic_kind:'opaque-script-error',diagnostic_stack:'unavailable'});
  assert.deepEqual(safeEvent({tags:[{key:'diagnostic_kind',value:'secret note'}]}).tags, {});
});
test('exposes only validated build transitions, boot change and SDK classification',()=>{
 const tags=Object.entries({current_mode:'mas-testflight',build_change:'upgrade',boot_change:'same',current_build:'208',diagnostic_kind:'apple-sdk-frame'}).map(([key,value])=>({key,value}));
 assert.deepEqual(safeEvent({tags}).tags,Object.fromEntries(tags.map(({key,value})=>[key,value])));
 assert.deepEqual(safeEvent({tags:tags.map(tag=>({...tag,value:'private'}))}).tags,{});
});

test('production with no indexed environment returns a scoped empty result, not 404', async () => {
  const report = await inspect(config, async url => {
    if (url.searchParams.has('environment')) return new Response('{}', {status:404});
    if (url.searchParams.get('query') !== 'environment:production') return new Response(JSON.stringify([{id:'preview-only',project:{slug:'web'}}]));
    return new Response('[]');
  });
  assert.equal(report.status, 'ok');
  assert.deepEqual(report.issues, []);
  assert.equal(report.coverage, 'collection_not_verified_by_query');
});
test('a real 404 remains unavailable instead of being converted to no issues', async () => {
  const report = await inspect(config, async () => new Response('{}', {status:404}));
  assert.equal(report.status, 'unavailable');
  assert.equal(report.reason, 'http_404');
});
test('environment cannot inject search operators', async () => {
  let called = false;
  const report = await inspect({...config,environment:'production OR environment:preview'}, async () => {called=true;return new Response('[]');});
  assert.equal(report.status, 'unavailable');
  assert.equal(called, false);
});
