const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
// The index contains local paths, never credentials. A different login cannot reuse it.
function createSavedAttachments(file) {
  let entries = {}
  try {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) entries = stored
  } catch {}
  const key = (token, url) => createHash('sha256').update(token + '\n' + url).digest('hex')
  return {
    find(token, url) {
      const saved = entries[key(token, url)]
      if (!saved) return
      try {
        const stat = fs.statSync(saved.path)
        if (stat.isFile() && stat.size === saved.size && stat.mtimeMs === saved.mtimeMs) return saved.path
      } catch {}
    },
    remember(token, url, destination) {
      const stat = fs.statSync(destination)
      entries[key(token, url)] = {path: destination, size: stat.size, mtimeMs: stat.mtimeMs}
      entries = Object.fromEntries(Object.entries(entries).slice(-1000))
      fs.mkdirSync(path.dirname(file), {recursive: true})
      const temporary = file + '.tmp'
      fs.writeFileSync(temporary, JSON.stringify(entries), {mode: 0o600})
      fs.renameSync(temporary, file)
    }
  }
}
async function copyToDownloadDirectory(source, directory, name) {
  const ext = path.extname(name), stem = name.slice(0, name.length - ext.length)
  for (let i = 0; i < 10000; i++) {
    const destination = path.join(directory, i ? `${stem} (${i})${ext}` : name)
    try {
      await fs.promises.copyFile(source, destination, fs.constants.COPYFILE_EXCL)
      return destination
    } catch (error) { if (error.code !== 'EEXIST') throw error }
  }
  throw Error('No available download filename')
}
module.exports = {createSavedAttachments, copyToDownloadDirectory}
