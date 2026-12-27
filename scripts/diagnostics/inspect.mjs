import { pathToFileURL } from 'node:url';

const origin = 'https://sentry.io';
const safeToken = value => typeof value === 'string' && /^[\w.@+:/-]{1,160}$/.test(value) ? value : undefined;
const address = value => typeof value === 'string' && /^0x[a-fA-F0-9]{1,16}$/.test(value) ? value : undefined;
const pick = values => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
export function safeIssue(issue) {
  return pick({ id: safeToken(issue.id), shortId: safeToken(issue.shortId), status: safeToken(issue.status),
    project: safeToken(issue.project?.slug), firstSeen: safeToken(issue.firstSeen), lastSeen: safeToken(issue.lastSeen),
    lifetimeEvents: /^\d+$/.test(issue.count) ? String(issue.count) : undefined });
}
const tagValues = new Map(Object.entries({
  current_mode:['mas-testflight','mas-production','mas-preflight','production','preview','local-preview'],
  build_change:['upgrade','downgrade','same','unknown'],
  boot_change:['changed','same','unknown'],
  diagnostic_kind:['apple-sdk-frame','opaque-script-error','resize-observer-loop','unclassified'],
  diagnostic_stack:['app-location','unavailable'],
  surface:['web','desktop-renderer','desktop-main','ios-native','desktop-native'],
  kind:['main-exception','render-process-gone','child-process-gone','native-crash','native-collector-unavailable','previous-run-interrupted'],
  reason:['crashed','oom','abnormal-exit','launch-failed','integrity-failure','unknown']}));
function allowedTag({key, value}) {
  if (key === 'current_build') return typeof value === 'string' && /^\d{1,9}(\.\d{1,9}){0,2}$/.test(value);
  return tagValues.get(key)?.includes(value);
}
export function safeEvent(event) {
  return pick({ id: safeToken(event.eventID), release: safeToken(typeof event.release === 'string' ? event.release : event.release?.version),
    tags: Object.fromEntries((event.tags || []).filter(allowedTag).map(tag => [tag.key, tag.value])),
    build: safeToken(typeof event.dist === 'string' ? event.dist : event.dist?.name), dateCreated: safeToken(event.dateCreated), platform: safeToken(event.platform),
    debugImages: (event.entries?.find(entry => entry.type === 'debugmeta')?.data?.images || event.debugMeta?.images || []).slice(0, 300).map(image => pick({ id: /^[a-fA-F0-9-]{32,36}$/.test(image.debug_id || '') ? image.debug_id : undefined, address: address(image.image_addr), size: Number.isSafeInteger(image.image_size) ? image.image_size : undefined })),
    exceptions: (event.entries || []).filter(entry => entry.type === 'exception').flatMap(entry => entry.data?.values || []).map(exception => ({
      type: safeToken(exception.type),
      mechanism: ['auto.browser.global_handlers.onerror','auto.browser.global_handlers.onunhandledrejection','auto.function.react.error_handler'].includes(exception.mechanism?.type) ? exception.mechanism.type : undefined,
      frames: (exception.stacktrace?.frames || []).map(frame => pick({
        instructionAddress: address(frame.instructionAddr), imageAddress: address(frame.imageAddr), symbolAddress: address(frame.symbolAddr),
        file: safeToken(String(frame.filename || '').split(/[?#]/)[0].split(/[\\/]/).pop()),
        function: /^[\w.$<>]{1,160}$/.test(frame.function || '') ? frame.function : undefined,
        line: Number.isInteger(frame.lineNo) ? frame.lineNo : undefined,
        column: Number.isInteger(frame.colNo) ? frame.colNo : undefined,
        inApp: typeof frame.inApp === 'boolean' ? frame.inApp : undefined,
      })),
    })),
  });
}

export async function inspect(config, fetcher = fetch) {
  const { token, org, projects, environment, start, end, issueId } = config;
  const valid = token && /^[\w-]+$/.test(org || '') && projects?.length && projects.every(p => /^\d+$/.test(p)) &&
    typeof environment === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(environment) && Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end)) && Date.parse(start) < Date.parse(end);
  if (!valid) return { status: 'unavailable', reason: 'missing_or_invalid_configuration', coverage: 'not_verified' };
  const report = { status: 'ok', window: { start, end }, environment, projects, coverage: 'collection_not_verified_by_query', issues: [] };
  async function request(path, params) {
    const url = new URL(path, origin);
    url.search = params?.toString() || '';
    const response = await fetcher(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`http_${response.status}`);
    return response;
  }
  try {
    let cursor;
    const seen = new Set();
    for (let page = 0; page < 20; page++) {
      // An unindexed environment in the environment parameter returns HTTP 404.
      // Search by the same exact environment instead; never broaden to all environments.
      const params = new URLSearchParams({ start, end, query: `environment:${environment}`, sort: 'date', limit: '100' });
      projects.forEach(project => params.append('project', project));
      if (cursor) params.set('cursor', cursor);
      const response = await request(`/api/0/organizations/${org}/issues/`, params);
      const issues = await response.json();
      if (!Array.isArray(issues)) throw new Error('invalid_response');
      if (issues.some(issue => !projects.includes(issue.project?.slug) && !projects.includes(String(issue.project?.id)))) throw new Error('unexpected_project');
      report.issues.push(...issues.map(safeIssue));
      const next = (response.headers.get('link') || '').split(',').find(link => /rel="next"/.test(link) && /results="true"/.test(link));
      if (!next) break;
      cursor = /cursor="([^"]+)"/.exec(next)?.[1];
      if (!cursor || seen.has(cursor) || page === 19) throw new Error('pagination_incomplete');
      seen.add(cursor);
    }
    if (issueId) {
      if (!report.issues.some(issue => issue.id === issueId)) throw new Error('issue_outside_query');
      const response = await request(`/api/0/organizations/${org}/issues/${encodeURIComponent(issueId)}/events/latest/`, new URLSearchParams({start,end,environment}));
      report.latestEvent = safeEvent(await response.json());
      report.latestEventScope = 'query_environment_and_window';
    }
  } catch (error) {
    report.status = report.issues.length ? 'partial' : 'unavailable';
    report.reason = /^(http_\d+|invalid_response|unexpected_project|pagination_incomplete|issue_outside_query)$/.test(error.message) ? error.message : 'request_failed';
  }
  return report;
}

// Beijing calendar day, independent of the machine timezone; end is exclusive.
export function previousDay(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 3600000);
  const end = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 8 * 3600000);
  return { start: new Date(end.getTime() - 86400000).toISOString(), end: end.toISOString() };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const allowed = ['--start', '--end', '--issue'];
  if (args.length % 2 || args.some((arg, i) => i % 2 === 0 && !allowed.includes(arg))) {
    console.error('Usage: node inspect.mjs [--start ISO --end ISO] [--issue ID]');
    process.exitCode = 2;
  } else {
    const options = Object.fromEntries(Array.from({ length: args.length / 2 }, (_, i) => [args[i * 2], args[i * 2 + 1]]));
    const range = previousDay();
    const report = await inspect({ token: process.env.SYNCA_SENTRY_READ_TOKEN, org: process.env.SYNCA_SENTRY_ORG,
      projects: (process.env.SYNCA_SENTRY_PROJECTS || '').split(',').filter(Boolean), environment: process.env.SYNCA_SENTRY_ENVIRONMENT,
      start: options['--start'] || range.start, end: options['--end'] || range.end, issueId: options['--issue'] });
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.status === 'ok' ? 0 : 2;
  }
}
