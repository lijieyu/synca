const fs = require('node:fs')
const path = require('node:path')
// Private main-process state. Never expose capability-bearing bookmarks to the renderer.
function createDirectoryAccess({app, file}) {
  let saved
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (typeof data.directory === 'string' && path.isAbsolute(data.directory) && typeof data.bookmark === 'string') saved = data
  } catch {}
  const scoped = typeof app.startAccessingSecurityScopedResource === 'function'
  function acquire(directory) {
    if (!scoped || !saved || path.resolve(directory) !== saved.directory) return () => {}
    try { return app.startAccessingSecurityScopedResource(saved.bookmark) }
    catch { throw Object.assign(Error('Directory authorization expired'), {code:'EACCES'}) }
  }
  return {
    remember(directory, bookmark) {
      if (!path.isAbsolute(directory)) throw Error('Invalid directory')
      if (scoped && (typeof bookmark !== 'string' || !bookmark)) throw Error('Directory authorization could not be saved')
      const next = {directory:path.resolve(directory), bookmark:bookmark || ''}
      fs.mkdirSync(path.dirname(file), {recursive:true})
      fs.writeFileSync(file + '.tmp', JSON.stringify(next), {mode:0o600})
      fs.renameSync(file + '.tmp', file)
      saved = next
    },
    acquire,
    async withAccess(directory, operation) {
      const stop = acquire(directory)
      try { return await operation() } finally { stop() }
    }
  }
}
module.exports = {createDirectoryAccess}
