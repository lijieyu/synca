// Only report a completed write, never merely the start of a browser download.
function observeDownload(item, contents, isCurrent = () => true, reveal = () => {}) {
  item.once('done', (_event, state) => {
    if (contents.isDestroyed() || !isCurrent()) return;
    if (state === 'completed') {
      // Revealing a saved file is best effort; the write already succeeded.
      try { reveal(item.getSavePath()); } catch {}
      contents.send('desktop:download-saved');
    }
    else if (state === 'interrupted') contents.send('desktop:download-failed');
  });
}
module.exports = { observeDownload };
