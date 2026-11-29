const { captureShortcutChord, defaultShortcuts, matchShortcut, shortcutAccelerator } = require('./app-shortcuts-policy.cjs')

/** Fixed application bindings only. Never read legacy app-shortcuts.json. */
function installAppShortcuts({ ipcMain, home, platform, prepareMenu, showSettings, setClearEnabled = () => {} }) {
  const config = defaultShortcuts(platform)
  let window, clearAvailable = false
  const page = () => window?.webContents
  const workspace = () => page() && !page().isDestroyed() && page().getURL() === home+'/'
  const foreground = () => workspace() && window.isVisible() && window.isFocused()
  const trusted = event => event.sender === page() && !!event.senderFrame &&
    event.senderFrame === event.sender.mainFrame && event.senderFrame.url === home+'/'
  const refreshMenu = () => prepareMenu(config, clearAvailable)()
  const send = action => page().send('desktop:'+action)

  function menuAction(action, event) {
    if (!Object.hasOwn(config, action) || event?.triggeredByAccelerator || !workspace()) return
    if (action === 'settings' && showSettings) showSettings()
    else if (foreground() && (action !== 'clear-completed' || clearAvailable)) send(action)
  }
  function captureConflict(accelerator) {
    const chord = captureShortcutChord(accelerator, platform)
    return !!chord && Object.values(config).includes(chord)
  }
  ipcMain.on('desktop:clear-available', (event, available) => {
    if (!trusted(event) || typeof available !== 'boolean' || available === clearAvailable) return
    clearAvailable = available
    setClearEnabled(available)
  })
  function beforeInput(event, input) {
    if (!foreground()) return
    page().setIgnoreMenuShortcuts(Boolean(input.isComposing))
    if (input.type !== 'keyDown') return
    const action = matchShortcut(config, {
      key: input.key, code: input.code, control: input.control,
      alt: input.alt, shift: input.shift, meta: input.meta, composing: input.isComposing,
      repeat: input.isAutoRepeat, altGraph: input.modifiers?.includes('altGr'),
    }, true)
    if (!action) return
    // Dispatch once before either Chromium or the application menu sees the key.
    event.preventDefault()
    if (!input.isAutoRepeat && (action !== 'clear-completed' || clearAvailable)) send(action)
  }
  function attach(owner) {
    window = owner
    const contents = owner.webContents
    contents.on('before-input-event', beforeInput)
    const resetCommands = () => {
      contents.setIgnoreMenuShortcuts(false)
      if (clearAvailable) { clearAvailable = false; setClearEnabled(false) }
    }
    contents.on('did-start-navigation', details => {
      if (details.isMainFrame && (!details.isSameDocument || details.url !== home+'/')) resetCommands()
    })
    contents.on('render-process-gone', resetCommands)
    owner.on('blur', () => contents.setIgnoreMenuShortcuts(false))
    owner.once('closed', () => { window = undefined; clearAvailable = false; refreshMenu() })
  }
  refreshMenu()
  return { attach, menuAction, captureConflict }
}
module.exports = { installAppShortcuts, shortcutAccelerator }
