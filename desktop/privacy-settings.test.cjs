const {test}=require('node:test');
const assert=require('node:assert/strict');
const {privacySettingsURL}=require('./app/capture/privacy-settings.cjs');
for(const pane of ['Privacy_ScreenCapture','Privacy_Accessibility']){
 test(`${pane}: uses System Settings on Ventura and later`,()=>{
  for(const release of ['22.0.0','24.6.0','25.1.0'])assert.equal(privacySettingsURL(pane,release),`x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?${pane}`);
 });
 test(`${pane}: retains System Preferences on Monterey`,()=>{
  assert.equal(privacySettingsURL(pane,'21.6.0'),`x-apple.systempreferences:com.apple.preference.security?${pane}`);
 });
}
