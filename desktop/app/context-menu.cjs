const { app, clipboard, ClipboardItem, dialog, Menu, nativeImage, shell } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const openApplication = promisify(execFile)
const attachmentActions = new Set(['preview', 'save', 'saveAs', 'reveal'])

function webLink(value) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch { return null }
}

function attachmentURL(value, home) {
  try {
    const url = new URL(value, home)
    return url.origin === home && !url.username && !url.password && /^\/api\/media\/[A-Za-z0-9_.-]+$/.test(url.pathname)
      && !url.search && !url.hash ? url.href : null
  } catch { return null }
}

const { safeFileName } = require('./file-names.cjs')

function installContextMenus(window, ses, handle, getSession, getDirectory, cfg, asksForLocation = () => true, directoryServices = {}) {
  const withDirectoryAccess = async (directory, operation) => directoryServices.directoryAccess?.withAccess(directory, operation) ?? operation()
  const home=cfg.home
  const page = window.webContents
  let currentMenu
  let tempRoot
  let savedAttachments
  const savedFiles = () => savedAttachments ||= require('./saved-attachments.cjs').createSavedAttachments(path.join(app.getPath('userData'), 'saved-attachments.json'))
  let tempCreation
  async function temporaryDirectory() {
    tempCreation ||= fs.mkdtemp(path.join(app.getPath('temp'), 'synca-attachments-')).then(dir => (tempRoot = dir))
    return fs.mkdtemp(path.join(await tempCreation, 'item-'))
  }
  app.once('will-quit', () => { if (tempRoot) require('node:fs').rmSync(tempRoot, {recursive: true, force: true}) })
  async function performAttachment(action, attachment) {
    const url = attachmentURL(attachment?.url, home)
    const token = getSession()
    if (!url || !token || (action === 'preview' && (attachment?.kind !== 'image' || process.platform !== 'darwin'))) throw Error('Invalid attachment')
    const name = safeFileName(attachment.name || new URL(url).pathname.split('/').pop())
    let destination
    if (action === 'saveAs' || (action === 'save' && asksForLocation())) {
      const chosen = await dialog.showSaveDialog(window, {defaultPath: path.join(getDirectory(), name)})
      if (chosen.canceled || !chosen.filePath) return
      destination = chosen.filePath
    }
    const sessionIsCurrent = () => getSession() === token && !window.isDestroyed() &&
      !page.isDestroyed() && new URL(page.getURL()).origin === home &&
      (!attachment.expiresAt || Date.parse(attachment.expiresAt) > Date.now())
    if (!sessionIsCurrent()) throw Error('Attachment unavailable')
    if (action === 'reveal') {
      const existing = await withDirectoryAccess(getDirectory(), () => savedFiles().find(token, url)).catch(() => undefined)
      if (existing) { shell.showItemInFolder(existing); return }
    }
    const response = await ses.fetch(url, {headers: {Authorization: 'Bearer ' + token}, redirect: 'error',
      cache: 'no-store', signal: AbortSignal.timeout(120000), bypassCustomProtocolHandlers: !cfg.local})
    if (!response.ok || !response.body) throw Error('Download failed')
    if (action === 'copyImage') {
      const image = nativeImage.createFromBuffer(Buffer.from(await response.arrayBuffer()))
      if (!sessionIsCurrent() || image.isEmpty()) throw Error('Image unavailable')
      await clipboard.write([new ClipboardItem({'image/png': new Blob([image.toPNG()], {type:'image/png'})})])
      return
    }
    const directory = await temporaryDirectory()
    const local = path.join(directory, name)
    try {
      const file = await fs.open(local, 'wx', 0o600)
      await pipeline(Readable.fromWeb(response.body), file.createWriteStream())
      if (!sessionIsCurrent()) throw Error('Attachment unavailable')
      if (['save', 'saveAs', 'reveal'].includes(action)) {
        destination = await require('./save-recovery.cjs').saveWithRecovery({
          isCurrent: sessionIsCurrent,
          write: async (replacement, replacementDirectory) => {
            const target = replacementDirectory ? null : replacement || destination
            const directory = replacementDirectory || (target ? path.dirname(target) : getDirectory())
            return withDirectoryAccess(directory, async () => {
              if (target) { await fs.copyFile(local, target); return target }
              return require('./saved-attachments.cjs').copyToDownloadDirectory(local, directory,
                replacementDirectory && destination ? path.basename(destination) : name)
            })
          },
          choose: async () => {
            const locale = await page.executeJavaScript('document.documentElement.lang').catch(() => app.getLocale())
            const message = /^zh/i.test(locale)
              ? (/Hant|TW|HK/i.test(locale) ? '無法寫入原儲存位置。請選擇儲存位置，以授權並繼續儲存。' : '无法写入原保存位置。请选择保存位置，以授权并继续保存。')
              : 'Cannot write to the previous location. Choose a location to allow access and continue saving.'
            if (process.platform === 'darwin' && directoryServices.chooseDirectory) return directoryServices.chooseDirectory(message)
            return dialog.showSaveDialog(window, {defaultPath: destination || path.join(getDirectory(), name), message})
          }
        })
        if (!destination) return
        try { await withDirectoryAccess(path.dirname(destination), () => savedFiles().remember(token, url, destination)) } catch (error) { console.warn('Could not remember saved attachment', error.code) }
        if (sessionIsCurrent()) {
          try { shell.showItemInFolder(destination) } catch {}
          page.send('desktop:download-saved')
        }
      } else if (action === 'preview') {
        // Never invoke a file's default handler. Preview receives a local file argument only.
        await openApplication('/usr/bin/open', ['-b', 'com.apple.Preview', local])
      } else {
        shell.showItemInFolder(local)
      }
    } catch (error) {
      await fs.rm(directory, {recursive: true, force: true})
      throw error
    } finally {
      if (['save', 'saveAs', 'reveal'].includes(action)) await fs.rm(directory, {recursive: true, force: true})
    }
  }

  async function copyRecord(args) {
    if (typeof args?.text === 'string') await clipboard.writeText(args.text)
    else if (args?.attachment?.kind === 'image') await performAttachment('copyImage', args.attachment)
    else throw Error('Copy unavailable')
  }
  // The same trusted-main-frame guard as native menus applies to button copies.
  // Keep browser clipboard/read permissions denied; expose only this write action.
  handle('copy-record', copyRecord)
  handle('paste-into-note', () => {
    if (!getSession() || !window.isFocused() || !page.isFocused()) throw Error('Inactive note window')
    page.paste()
  })
  // Business menus render in React on every platform. Keep file-system actions behind
  // the same main-frame, signed-in, same-origin and current-session validation.
  handle('attachment-action', (action, attachment) => {
    if (!attachmentActions.has(action)) throw Error('Invalid attachment action')
    return performAttachment(action, attachment)
  })

  function popup(template, position, choose) {
    currentMenu?.closePopup(window)
    const menu = Menu.buildFromTemplate(template)
    currentMenu = menu
    menu.popup({window, ...position, callback: () => {
      if (currentMenu === menu) currentMenu = undefined
      // Electron calls popup's close callback before some native click callbacks.
      setImmediate(() => choose?.(null))
    }})
  }

  page.on('context-menu', async (event, p) => {
    // Record and sidebar menus prevent the DOM default; Chromium emits this event for the remainder.
    const link = webLink(p.linkURL)
    if (!p.isEditable && !p.selectionText && !link) return
    event.preventDefault()
    const locale = await page.executeJavaScript('document.documentElement.lang').catch(() => app.getLocale())
    if (page.isDestroyed() || !window.isVisible()) return
    const labels = /^zh/i.test(locale) ? (/Hant|TW|HK/i.test(locale)
      ? ['打開連結','拷貝連結'] : ['打开链接','拷贝链接']) : ['Open Link','Copy Link']
    const template = []
    if (link) template.push({id:'openLink',label:labels[0],click:() => void shell.openExternal(link).catch(console.error)},
      {id:'copyLink',label:labels[1],click:() => void clipboard.writeText(link).catch(console.error)})
    if (p.isEditable) {
      if (template.length) template.push({type:'separator'})
      const flags = p.editFlags
      for (const group of [['undo','redo'], ['cut','copy','paste'], ['selectAll']]) {
        if (group[0] !== 'undo') template.push({type:'separator'})
        for (const role of group) template.push({id:role, role, enabled:flags['can'+role[0].toUpperCase()+role.slice(1)]})
      }
    } else if (p.selectionText) template.push({id:'copySelection',role:'copy'})
    popup(template, {x:p.x, y:p.y})
  })
}

module.exports = {installContextMenus}
