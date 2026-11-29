const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const {prepareJsonWrite}=require('./shortcut-preferences.cjs')
const { captureShortcutChord, changeShortcut, defaultShortcuts, matchShortcut, readShortcuts, shortcutAccelerator } = require('./app-shortcuts-policy.cjs')

function installAppShortcuts({ ipcMain, home, platform, file, prepareMenu, showSettings,
  setClearEnabled = () => {}, getRegisteredCaptureShortcut = () => undefined, prepareCaptureReset = () => undefined }) {
  let config = defaultShortcuts(platform)
  try {
    config = readShortcuts(JSON.parse(fs.readFileSync(file, 'utf8')), platform) ?? config
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('App shortcut preferences could not be read')
  }

  let window, clearAvailable = false, recording = null
  const page = () => window?.webContents
  const workspace = () => page() && !page().isDestroyed() && page().getURL() === home+'/'
  const foreground = () => workspace() && window.isVisible() && window.isFocused()
  const trusted = event => event.sender === page() && !!event.senderFrame &&
    event.senderFrame === event.sender.mainFrame && event.senderFrame.url === home+'/'
  const refreshMenu = () => prepareMenu(config, clearAvailable)()

  function setRecording(recorder) {
    recording = recorder
    if (page() && !page().isDestroyed()) page().setIgnoreMenuShortcuts(recorder !== null)
  }

  function send(action) { page().send('desktop:'+action) }
  function menuAction(action, event) {
    if (!Object.hasOwn(config, action) || recording || event?.triggeredByAccelerator || !workspace()) return
    if (action === 'settings' && showSettings) showSettings()
    else if (foreground() && (action !== 'clear-completed' || clearAvailable)) send(action)
  }

  function captureConflict(accelerator) {
    const chord = captureShortcutChord(accelerator, platform)
    return !!chord && Object.values(config).includes(chord)
  }

  function consumeCaptureShortcut() {
    if (foreground()) {
      if (recording === 'app') send('shortcut-capture-conflict')
      else if (recording === 'capture') send('shortcut-capture-current')
    }
    return recording !== null
  }

  function save(action, chord) {
    const result = changeShortcut(config, platform, action, chord)
    if ('error' in result) return result
    const captureChord = captureShortcutChord(getRegisteredCaptureShortcut(), platform)
    if (captureChord && (action === null ? Object.values(result.config).includes(captureChord) : chord === captureChord))
      return { error: 'capture' }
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

  function reset(){
    const next=defaultShortcuts(platform)
    let appWrite,captureWrite,menuChanged=false
    try{
      const installMenu=prepareMenu(next,clearAvailable)
      appWrite=prepareJsonWrite(file,next)
      captureWrite=prepareCaptureReset((left,right)=>{
        const chord=captureShortcutChord(left,platform)
        return !!chord&&chord===captureShortcutChord(right,platform)
      })
      if(!captureWrite||'error' in captureWrite){appWrite.rollback();return{error:captureWrite?.error??'save'}}
      menuChanged=true
      installMenu()
      appWrite.commit()
      captureWrite.persist()
    }catch{
      // No asynchronous boundary: key handlers cannot observe a half-reset.
      try{captureWrite?.rollback?.()}catch(error){console.error('Capture shortcut rollback failed',error.code)}
      try{appWrite?.rollback()}catch(error){console.error('App shortcut rollback failed',error.code)}
      if(menuChanged)refreshMenu()
      return{error:'save'}
    }
    config=next
    const capture=captureWrite.finish()
    appWrite.finish()
    setRecording(null)
    return{config,capture}
  }

  const handle = (channel, callback) => ipcMain.handle('desktop:'+channel,(event,...args) => {
    if (!trusted(event)) throw Error('Invalid desktop view')
    return callback(...args)
  })
  handle('shortcuts', () => config)
  handle('shortcut-change', save)
  handle('shortcuts-reset',reset)
  handle('shortcut-record', (recorder, active) => {
    if (!['app', 'capture'].includes(recorder) || typeof active !== 'boolean')
      throw Error('Invalid recording state')
    if (active) {
      if (!foreground() || recording && recording !== recorder) throw Error('Shortcut recorder unavailable')
      setRecording(recorder)
    } else if (recording === recorder) setRecording(null)
  })
  ipcMain.on('desktop:clear-available', (event, available) => {
    if (!trusted(event) || typeof available !== 'boolean' || available === clearAvailable) return
    clearAvailable = available
    setClearEnabled(available)
  })

  function beforeInput(event, input) {
    if (recording || !foreground()) return
    // Let composing input reach Chromium while keeping the menu from claiming its chord.
    page().setIgnoreMenuShortcuts(Boolean(input.isComposing))
    if (input.type !== 'keyDown') return
    const action = matchShortcut(config, {
      key: input.key, code: input.code, control: input.control,
      alt: input.alt, shift: input.shift, meta: input.meta, composing: input.isComposing,
      repeat: input.isAutoRepeat, altGraph: input.modifiers?.includes('altGr'),
    }, true)
    if (!action) return
    // Own accelerator keydown, including repeats, before Electron or Chromium can act.
    event.preventDefault()
    if (!input.isAutoRepeat && (action !== 'clear-completed' || clearAvailable)) send(action)
  }

  function attach(owner) {
    window = owner
    const contents = owner.webContents
    const stop = () => setRecording(null)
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
      recording = null
      clearAvailable = false
      refreshMenu()
    })
  }

  refreshMenu()
  return { attach, menuAction, captureConflict, consumeCaptureShortcut, get recording() { return recording !== null } }
}

module.exports = { installAppShortcuts, shortcutAccelerator }
