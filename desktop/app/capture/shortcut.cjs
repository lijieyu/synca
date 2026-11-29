// Preserve deliberate custom bindings; migrate only the former default on macOS.
function captureShortcut(platform,saved){
 const previous='CommandOrControl+Shift+A';
 if(platform==='darwin'&&(!saved||saved===previous))return 'Alt+Q';
 return saved||previous;
}
module.exports={captureShortcut};
