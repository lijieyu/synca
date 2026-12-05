const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
// Guard against reintroducing pointer injection to work around hover content.
for(const file of ['scroll-input.m','windows-scroll-input.cpp'])test(`${file}: automatic capture never repositions the pointer`,()=>{
 const source=fs.readFileSync(path.join(__dirname,'native',file),'utf8');
 assert.doesNotMatch(source,/CGWarpMouseCursorPosition|CGEventCreateMouseEvent|SetCursorPos|MOUSEEVENTF_MOVE/);
 if(file.endsWith('.m')){
  assert.doesNotMatch(source,/CGEventSetLocation/);
  assert.match(source,/CGRectContainsPoint\(region,cursor\)/);
  assert.match(source,/windowAt\(cursor,NO\)/);
 }
});
