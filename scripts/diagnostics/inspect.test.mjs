import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, safeIssue, safeEvent, previousDay } from './inspect.mjs';

const config = { token: 'private', org: 'synca', projects: ['web'], environment: 'production', start: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z' };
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
    return new Response(JSON.stringify([{ id: String(calls.length), title: 'user private text', count: '12', status: 'unresolved', project: { slug: 'web' } }]), { headers: calls.length === 1 ? { Link: '<https://sentry.io/api/0/organizations/synca/issues/?cursor=next>; rel="next"; results="true"; cursor="next"' } : {} });
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.issues.length, 2);
  for (const url of calls) {
    assert.equal(url.searchParams.get('project'), 'web');
    assert.equal(url.searchParams.get('start'), config.start);
    assert.equal(url.searchParams.get('environment'), 'production');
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
    return new Response(JSON.stringify([{id:'1',project:{slug:'web'}}]), {headers:{Link:'<https://attacker.example>; rel="next"; results="true"; cursor="next"'}});
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.reason, 'http_429');
  assert.equal((await inspect(config, async () => new Response(JSON.stringify([{id:'1',project:{slug:'other'}}])))).reason, 'unexpected_project');
});
test('selected issue evidence keeps the same environment and time window', async () => {
  let requests = 0;
  const report = await inspect({...config,issueId:'1'}, async url => {
    if (++requests === 1) return new Response(JSON.stringify([{id:'1',project:{slug:'web'}}]));
    assert.equal(url.pathname, '/api/0/organizations/synca/issues/1/events/latest/');
    assert.equal(url.searchParams.get('environment'), 'production');
    assert.equal(url.searchParams.get('start'), config.start);
    assert.equal(url.searchParams.get('end'), config.end);
    return new Response(JSON.stringify({eventID:'sample'}));
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.latestEvent.id, 'sample');
});
