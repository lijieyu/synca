const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createCapturePreferences}=require('./app/capture/preferences.cjs');
test('save location follows last successful screenshot, then configured downloads, then OS Downloads',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'synca-save-preferences-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const downloads=path.join(root,'Downloads'),configured=path.join(root,'custom'),last=path.join(root,'screenshots');for(const dir of [downloads,configured,last])fs.mkdirSync(dir);
 const settings=path.join(root,'desktop-preferences.json'),preferences=path.join(root,'capture-preferences.json');
 let store=createCapturePreferences(root,downloads);assert.equal(store.directory(),downloads);
 fs.writeFileSync(settings,JSON.stringify({directory:configured}));assert.equal(store.directory(),configured);
 store.update({shortcut:'Alt+Q'});store.update({saveDirectory:last});
 store=createCapturePreferences(root,downloads);assert.equal(store.directory(),last,'restart remembers last location');
 store.update({shortcut:'Alt+Shift+Q'});assert.equal(store.directory(),last,'shortcut changes preserve save location');
 assert.equal(store.read().shortcut,'Alt+Shift+Q');
 fs.rmdirSync(last);assert.equal(store.directory(),configured,'deleted last folder falls back');
 fs.rmdirSync(configured);fs.writeFileSync(configured,'not a folder');assert.equal(store.directory(),downloads,'file paths cannot be save directories');
 fs.writeFileSync(settings,JSON.stringify({directory:42}));assert.equal(store.directory(),downloads);
 fs.writeFileSync(preferences,'invalid json');assert.equal(store.directory(),downloads,'corrupt optional preferences safely fall back');
 store.update({saveDirectory:downloads});assert.equal(store.read().saveDirectory,downloads);
});
