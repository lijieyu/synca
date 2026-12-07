// Keep the downloaded source alive while the user grants access through the OS panel.
async function saveWithRecovery({write, choose, isCurrent}) {
  try { return await write() } catch (error) {
    if (!['EACCES', 'EPERM', 'EROFS', 'ENOENT'].includes(error.code)) throw error
    if (!isCurrent()) throw Error('Attachment unavailable')
    const chosen = await choose()
    if (chosen.canceled || !chosen.filePath) return null
    if (!isCurrent()) throw Error('Attachment unavailable')
    return write(chosen.filePath)
  }
}
module.exports = {saveWithRecovery}
