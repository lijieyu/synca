#!/usr/bin/env bash
# Frontend configuration contains only the public ingestion key, never API credentials.
export VITE_SENTRY_DSN='https://0db8bcb9dc4cd2563fdc34bfbab4e7b9@o4512536858132480.ingest.us.sentry.io/4512536866062336'
export VITE_SENTRY_ENVIRONMENT="${1:?Explicit production or preview environment required}"
case "$VITE_SENTRY_ENVIRONMENT" in production|preview) ;; *) return 2 ;; esac
