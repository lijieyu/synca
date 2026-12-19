import { appleSdkUrl } from '../auth/apple.ts';
import type { ErrorEvent } from '@sentry/react';

const mechanisms = new Set(['auto.browser.global_handlers.onerror', 'auto.browser.global_handlers.onunhandledrejection', 'auto.function.react.error_handler']);
const signatures = new Map([
  ['Script error.', 'opaque-script-error'],
  ['Script error', 'opaque-script-error'],
  ['ResizeObserver loop limit exceeded', 'resize-observer-loop'],
  ['ResizeObserver loop completed with undelivered notifications.', 'resize-observer-loop'],
]);

const errorTypes = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError']);
function assetLocation(filename: string | undefined) {
  if (!filename) return undefined;
  const clean = filename.split(/[?#]/)[0];
  if (clean.startsWith('file:')) {
    const asset = /\/assets\/[\w.-]+\.js$/.exec(clean)?.[0];
    return asset ? `app://${asset}` : undefined;
  }
  // Retain bundled script locations for source mapping, not filesystem or user URLs.
  return /^(https?:\/\/[^/@]+|app:\/\/[^/]+)?\/assets\/[\w.-]+\.js$/.test(clean) ? clean : undefined;
}

export function sanitizeDiagnosticEvent(event: ErrorEvent): ErrorEvent | null {
  if (!event.exception?.values?.length) return null;
  const hasAppleFrame = event.exception.values.some(exception => exception.stacktrace?.frames?.some(
    frame => frame.filename?.split(/[?#]/)[0] === appleSdkUrl,
  ));
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: 'javascript',
    level: 'error',
    // Fixed classifications only: never send arbitrary exception text or URLs.
    tags: {
      diagnostic_kind: hasAppleFrame ? 'apple-sdk-frame' : signatures.get(event.exception.values[0]?.value || '') || 'unclassified',
      diagnostic_stack: event.exception.values.some(exception => exception.stacktrace?.frames?.some(
        frame => assetLocation(frame.filename) && Number.isInteger(frame.lineno) && frame.lineno! > 0,
      )) ? 'app-location' : 'unavailable',
    },
    exception: { values: event.exception.values.slice(0, 5).map(exception => ({
      type: errorTypes.has(exception.type || '') ? exception.type : 'Error',
      value: '[redacted]',
      mechanism: exception.mechanism ? { type: mechanisms.has(exception.mechanism.type) ? exception.mechanism.type : 'generic', handled: exception.mechanism.handled === true } : undefined,
      stacktrace: { frames: (exception.stacktrace?.frames || []).slice(-50).map(frame => ({
        ...(assetLocation(frame.filename) ? { filename: assetLocation(frame.filename) } : {}),
        ...(/^[\w.$<>]{1,160}$/.test(frame.function || '') ? { function: frame.function } : {}),
        ...(Number.isInteger(frame.lineno) ? { lineno: frame.lineno } : {}),
        ...(Number.isInteger(frame.colno) ? { colno: frame.colno } : {}),
        ...(typeof frame.in_app === 'boolean' ? { in_app: frame.in_app } : {}),
      })) },
    })) },
  };
}

export function createDiagnosticBudget() {
  let began = 0;
  let count = 0;
  return (now = Date.now()) => {
    if (now - began >= 60000) { began = now; count = 0; }
    return ++count <= 10;
  };
}
