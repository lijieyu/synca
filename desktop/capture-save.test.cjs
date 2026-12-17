const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {captureName, saveOptions, returnAfterSave} = require('./app/capture/save.cjs');

const time = new Date(2026, 0, 2, 3, 4, 5, 678);
test('local, sortable capture names use the UI language without a brand or timezone suffix', () => {
  for (const [lang, normal, long] of [['zh','截图','长截图'], ['zh-Hant','截圖','長截圖'], ['en','Screenshot','Long Screenshot']]) {
    assert.equal(captureName(lang, false, time), normal + ' 2026-01-02 03.04.05');
    assert.equal(captureName(lang, true, time), long + ' 2026-01-02 03.04.05');
  }
});
test('same-second captures get distinct suggestions without creating or replacing files', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'capture-save-'));
  t.after(() => fs.rm(dir, {recursive:true, force:true}));
  for (const suffix of ['', ' (2)', ' (3)']) {
    const {defaultPath} = await saveOptions(dir, 'zh', false, time);
    assert.equal(defaultPath, path.join(dir,'截图 2026-01-02 03.04.05' + suffix + '.png'));
    await fs.writeFile(defaultPath, 'fixture', {flag:'wx'});
  }
});
test('focus recovery is best-effort and cannot turn a successful save into a failed one', async () => {
  await returnAfterSave();
  let count = 0;
  await returnAfterSave(async () => { count++; throw new Error('closed'); });
  assert.equal(count, 1);
});

test('Windows captures the foreground handle only in the main process and checks the owner on return', async () => {
  const vm = require('node:vm');
  const root = path.join(__dirname, 'app/capture');
  const commands = [];
  const info = {handle:'123456789',pid:101,windows:[{x:0,y:0,width:640,height:480}]};
  const box = {
    module:{exports:{}}, __dirname:root,
    process:{platform:'win32',pid:987,resourcesPath:'/fixtures'},
    require(id) {
      if (id === 'electron') return {screen:{screenToDipRect:(_,rect)=>rect}};
      if (id === 'node:child_process') return {execFile(file,args,opts,done) {
        assert.equal(opts.windowsHide,true);
        commands.push([...args]);
        done(null,{stdout:JSON.stringify(info)});
      }};
      return require(id.startsWith('./') ? path.join(root,id) : id);
    },
  };
  vm.runInNewContext(await fs.readFile(path.join(root,'main.cjs'),'utf8'),box);
  const session = {};
  const bounds = await box.module.exports.windowBounds(session);
  assert.deepEqual(JSON.parse(JSON.stringify(bounds)),info.windows);
  await session.restore();
  assert.deepEqual(commands,[['--capture'],['--return-focus','987','123456789','101']]);
  info.pid=987;
  const self = {};
  await box.module.exports.windowBounds(self);
  assert.equal(self.restore,undefined);
});
