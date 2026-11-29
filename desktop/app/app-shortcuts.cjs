const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { changeShortcut, defaultShortcuts, matchShortcut, readShortcuts, shortcutAccelerator } = require('./app-shortcuts-policy.cjs')

function installAppShortcuts({ ipcMain, home, platform, file, prepareMenu, showSettings, setClearEnabled = () => {} }) {
  let config = defaultShortcuts(platform)
  try {
    config = readShortcuts(JSON.parse(fs.readFileSync(file, 'utf8')), platform) ?? config
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('App shortcut preferences could not be read')
  }

  let window, clearAvailable = false, recording = false
  const page = () => window?.webContents
  const workspace = () => page() && !page().isDestroyed() && page().getURL() === home+'/'
  const foreground = () => workspace() && window.isVisible() && window.isFocused()
  const trusted = event => event.sender === page() && !!event.senderFrame &&
    event.senderFrame === event.sender.mainFrame && event.senderFrame.url === home+'/'
  const refreshMenu = () => prepareMenu(config, clearAvailable)()

  function setRecording(active) {
    recording = active
    if (page() && !page().isDestroyed()) page().setIgnoreMenuShortcuts(active)
  }

  function send(action) { page().send('desktop:'+action) }
  function menuAction(action, event) {
    if (recording || event?.triggeredByAccelerator || !workspace()) return
    if (action === 'settings' && showSettings) showSettings()
    else if (foreground() && (action !== 'clear-completed' || clearAvailable)) send(action)
  }

  function save(action, chord) {
    const result = changeShortcut(config, platform, action, chord)
    if ('error' in result) return result
    const temp = file+'.'+randomUUID()+'.tmp'
    let menuChanged = false
    try {
      const installMenu = prepareMenu(result.config, clearAvailable)
      fs.writeFileSync(temp, JSON.stringify(result.config), { mode: 0o600, flag: 'wx' })
      menuChanged = true
      installMenu()
      fs.renameSync(temp, file)
      config = result.config
      return result
    } catch {
      try { fs.rmSync(temp, { force: true }) } catch {}
      if (menuChanged) refreshMenu()
      return { error: 'save' }
    }
  }

  const handle = (channel, callback) => ipcMain.handle('desktop:'+channel,(event,...args) => {
    if (!trusted(event)) throw Error('Invalid desktop view')
    return callback(...args)
  })
  handle('shortcuts', () => config)
  handle('shortcut-change', save)
  handle('shortcut-record', active => {
    if (typeof active !== 'boolean' || active && !foreground()) throw Error('Invalid recording state')
    setRecording(active)
  })
  ipcMain.on('desktop:clear-available', (event, available) => {
    if (!trusted(event) || typeof available !== 'boolean' || available === clearAvailable) return
    clearAvailable = available
    setClearEnabled(available)
  })

  function beforeInput(event, input) {
    if (recording || !foreground() || input.type !== 'keyDown') return
    const action = matchShortcut(config, {
      key: input.key, code: input.code, control: input.control,
      alt: input.alt, shift: input.shift, meta: input.meta,
      repeat: input.isAutoRepeat, altGraph: input.modifiers?.includes('altGr'),
    }, true)
    if (!action) return
    // Own accelerator keydown, including repeats, before Electron or Chromium can act.
    event.preventDefault()
    if (!input.isAutoRepeat && !input.isComposing && (action !== 'clear-completed' || clearAvailable)) send(action)
  }

  function attach(owner) {
    window = owner
    const contents = owner.webContents
    const stop = () => setRecording(false)
    contents.on('before-input-event', beforeInput)
    const resetCommands = () => {
      stop()
      if (clearAvailable) {
        clearAvailable = false
        setClearEnabled(false)
      }
    }
    contents.on('did-start-navigation', details => {
      if (details.isMainFrame && (!details.isSameDocument || details.url !== home+'/')) resetCommands()
    })
    contents.on('render-process-gone', resetCommands)
    owner.on('blur', stop)
    owner.on('hide', stop)
    owner.once('closed', () => {
      window = undefined
      recording = clearAvailable = false
      refreshMenu()
    })
  }

  refreshMenu()
  return { attach, menuAction, get recording() { return recording } }
}

module.exports = { installAppShortcuts, shortcutAccelerator }
