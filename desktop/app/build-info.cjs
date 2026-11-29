const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')

function validIdentity(info) {
  return typeof info?.version === 'string' && /^\d+\.\d+\.\d+$/.test(info.version) &&
    ['string','number'].includes(typeof info.build) && /^\d+(\.\d+){0,2}$/.test(String(info.build))
}

function readBuildInfo(resourcesPath, fallbackVersion, platform = process.platform) {
  if (platform === 'darwin') {
    try {
      // Apple may renumber the bundle during distribution, after our archive
      // phase stamps build-info.json. The installed top-level plist wins.
      const plist = path.join(resourcesPath, '..', 'Info.plist')
      if (fs.existsSync(plist)) {
        const bundle = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist],
          {encoding:'utf8', timeout:1000, maxBuffer:1024*1024, stdio:['ignore','pipe','ignore']}))
        const info = {version:bundle.CFBundleShortVersionString, build:bundle.CFBundleVersion}
        // Do not show the development Electron host's version as Synca's.
        if (/^(org\.haerth\.synca|cn\.haerth\.synca\.electron(?:\.preview(?:\.local)?)?)$/.test(bundle.CFBundleIdentifier) && validIdentity(info)) {
          return {version:info.version, build:String(info.build)}
        }
      }
    } catch { /* Keep launches usable if the bundle metadata cannot be read. */ }
  }
  try {
    const info = JSON.parse(fs.readFileSync(path.join(resourcesPath, 'build-info.json'), 'utf8'))
    if (validIdentity(info)) {
      return {version:info.version, build:String(info.build)}
    }
  } catch { /* Development and older unpackaged launches have no build metadata. */ }
  return {version:fallbackVersion, build:''}
}
module.exports = {readBuildInfo}
