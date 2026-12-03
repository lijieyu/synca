import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import os from 'node:os'
import path from 'node:path'
import { diagnosticsArchive } from './scripts/diagnostics-build.mjs'
import { execFileSync } from 'node:child_process'

export default defineConfig(({ command }) => {
  let revision = 'local'
  try {
    revision = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: process.env.SYNCA_SOURCE_ROOT || process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    if (command === 'build') throw new Error('A source revision is required for a production Web build')
  }
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replaceAll('-', '.')
  const diagnostics = command === 'build' && process.env.VITE_SENTRY_ENVIRONMENT
  const archive = process.env.SYNCA_DIAGNOSTICS_ARCHIVE || path.join(os.homedir(), '.local/share/synca/diagnostics')
  return { build: { sourcemap: diagnostics ? 'hidden' : false }, plugins: [react(), ...(diagnostics ? [diagnosticsArchive({ directory: archive, release: `synca@${revision}`, surface: process.env.SYNCA_DIAGNOSTIC_SURFACE || 'web' })] : [])], define: {
    __WEB_RELEASE__: JSON.stringify(`${date} · ${revision}`),
    __DIAGNOSTIC_RELEASE__: JSON.stringify(`synca@${revision}`),
  } }
})
