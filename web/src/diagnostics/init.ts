import * as Sentry from '@sentry/react';
import { createDiagnosticBudget, sanitizeDiagnosticEvent } from './privacy';

declare const __DIAGNOSTIC_RELEASE__: string;
const dsn = import.meta.env.VITE_SENTRY_DSN;
const environment = import.meta.env.VITE_SENTRY_ENVIRONMENT;
const enabled = Boolean(dsn && ['production', 'preview'].includes(environment));

if (enabled) {
  const accept = createDiagnosticBudget();
  Sentry.init({
    dsn,
    environment,
    release: __DIAGNOSTIC_RELEASE__,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
      stackFrameVariables: false, frameContextLines: 0, databaseQueryData: false, queues: false,
      graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false } },
    defaultIntegrations: false,
    integrations: [Sentry.globalHandlersIntegration(), Sentry.dedupeIntegration()],
    maxBreadcrumbs: 0,
    sampleRate: 1,
    beforeSend(event) {
      if (!accept()) return null;
      const clean = sanitizeDiagnosticEvent(event);
      if (!clean) return null;
      return { ...clean, release: __DIAGNOSTIC_RELEASE__, environment,
        tags: { ...clean.tags, surface: window.syncaDesktop ? 'desktop-renderer' : 'web' } };
    },
  });
}

export const diagnosticRootOptions = enabled ? { onUncaughtError: Sentry.reactErrorHandler() } : undefined;
