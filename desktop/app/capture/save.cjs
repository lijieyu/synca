const path = require('node:path');
const fs = require('node:fs/promises');

function captureName(language, long, now = new Date()) {
  const labels = language === 'zh' ? ['截图', '长截图']
    : language === 'zh-Hant' ? ['截圖', '長截圖'] : ['Screenshot', 'Long Screenshot'];
  const pad = n => String(n).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('.');
  return labels[long ? 1 : 0] + ' ' + date + ' ' + time;
}

async function saveOptions(directory, language, long, now) {
  const stem = path.join(directory, captureName(language, long, now));
  let defaultPath = stem + '.png';
  // Suggest a free name. The system dialog still handles permission and overwrite decisions.
  for (let n = 2; n <= 100; n++) {
    try { await fs.lstat(defaultPath); } catch { break; }
    defaultPath = stem + ' (' + n + ').png';
  }
  return { defaultPath, filters: [{ name: 'PNG', extensions: ['png'] }] };
}

async function returnAfterSave(restore) {
  // A closed source window or a refused focus change must not turn a saved file into a failure.
  try { await restore?.(); } catch { /* let the OS choose the next window */ }
}
module.exports = { captureName, saveOptions, returnAfterSave };
