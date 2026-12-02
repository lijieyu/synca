const {release}=require('node:os');
function privacySettingsURL(pane,darwinRelease=release()){
 // Darwin 22 is macOS 13, when System Settings replaced System Preferences.
 const target=Number.parseInt(darwinRelease,10)>=22?'com.apple.settings.PrivacySecurity.extension':'com.apple.preference.security';
 return `x-apple.systempreferences:${target}?${pane}`;
}
module.exports={privacySettingsURL};
