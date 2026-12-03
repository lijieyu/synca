import type { ErrorEvent } from '@sentry/react';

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
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: 'javascript',
    level: 'error',
    exception: { values: event.exception.values.slice(0, 5).map(exception => ({
      type: errorTypes.has(exception.type || '') ? exception.type : 'Error',
      value: '[redacted]',
      mechanism: exception.mechanism ? { type: 'generic', handled: exception.mechanism.handled === true } : undefined,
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
