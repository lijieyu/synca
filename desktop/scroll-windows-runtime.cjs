// Run in an isolated Windows Electron package with production capture/ and native/.
// Uses real DesktopCapturer and SendInput; only dialog selection is automated.
const {app,BrowserWindow,screen,clipboard,ClipboardItem,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.join(app.getPath('temp'),'synca-scroll-runtime-20261202');fs.mkdirSync(out,{recursive:true});
app.setPath('userData',path.join(out,'profile'));app.setAppUserModelId('cn.haerth.synca.scroll.qa');
fs.rmSync(path.join(out,'result.json'),{force:true});
const report={platform:process.platform,arch:process.arch,cases:[],startedAt:new Date().toISOString()};
function log(value){fs.appendFileSync(path.join(out,'progress.log'),JSON.stringify(value)+'\n');}
const delay=ms=>new Promise(r=>setTimeout(r,ms));let controller,target,saved,lastInput;
async function state(w){return w.webContents.executeJavaScript('window.scrollCapture.load()');}
async function wait(w,predicate){let last;for(let i=0;i<140;i++){last=await state(w);if(predicate(last))return last;await delay(250);}throw Error('State timeout: '+JSON.stringify(last));}
app.whenReady().then(async()=>{
 try{
  saved=await Promise.all((await clipboard.read()).filter(i=>i.types.length).map(async i=>new ClipboardItem(Object.fromEntries(await Promise.all(i.types.map(async t=>[t,await i.getType(t)]))))));
  const d=screen.getPrimaryDisplay();report.display={bounds:d.bounds,scale:d.scaleFactor};log(report.display);
  target=new BrowserWindow({x:d.bounds.x+40,y:d.bounds.y+40,width:800,height:650,frame:false,webPreferences:{sandbox:true}});
  controller=require('./capture/scroll-capture.cjs').installScrollingCapture({preferences:{directory:()=>out,update:()=>{}},services:{input:r=>{const input=require('./capture/scroll-input.cjs').createScrollInput(r,{convert:p=>screen.dipToScreenPoint(p),diagnostics:log});lastInput=input;return input;},dialog:{showSaveDialog:async()=>({filePath:path.join(out,'saved.png')})}}});
  for(const name of ['plain','fixed','overlap']){const fixed=name==='fixed',overlap=name==='overlap';target.setPosition(overlap?d.bounds.width-840:40,overlap?d.bounds.height-690:40);
   await target.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(`<style>html{scrollbar-width:none}body{margin:0;font:18px system-ui}section{height:97px;padding:15px 200px;box-sizing:border-box;white-space:nowrap}aside{position:fixed;left:0;top:0;bottom:0;width:180px;background:#eee;padding:16px;box-sizing:border-box}</style>${Array.from({length:32},(_,i)=>`<section style="background:hsl(${i*43%360} 30% ${80+i%9}%)">${i+1}. Native Windows capture<br>测试 ${i*i+17}</section>`).join('')}${fixed?'<aside>Fixed sidebar<p>固定侧栏</p><p>Navigation A</p><p>Navigation B</p><p>Navigation C</p></aside>':''}`));
   target.webContents.debugger.attach('1.3');const ref=await target.webContents.debugger.sendCommand('Page.captureScreenshot',{captureBeyondViewport:true,clip:{x:0,y:0,width:800,height:3104,scale:1}});target.webContents.debugger.detach();fs.writeFileSync(path.join(out,name+'-reference.png'),Buffer.from(ref.data,'base64'));target.setTitle('Synca isolated scrolling fixture');target.show();target.focus();log({fixtureFocus:require('node:child_process').spawnSync(path.join(process.resourcesPath,'native','test-fixture-focus.exe'),[],{encoding:'utf8',timeout:2000}).stdout});await delay(500);
   const r={x:overlap?d.bounds.width-760:120,y:overlap?d.bounds.height-470:160,width:540,height:360};
   await controller.start({rect:r,display:d.bounds,displayId:d.id,language:'zh'});
   const w=BrowserWindow.getAllWindows().find(w=>w!==target);const captureToolbar=w.getBounds();if(overlap)assert(captureToolbar.x<r.x+r.width&&captureToolbar.y<r.y+r.height&&captureToolbar.x+captureToolbar.width>r.x&&captureToolbar.y+captureToolbar.height>r.y);await w.webContents.executeJavaScript('window.scrollCapture.load()');
   const grown=await wait(w,s=>s.height>r.height*d.scaleFactor+400);assert.equal(Boolean(grown.cropped),fixed);log({fixed,grown});
   await w.webContents.executeJavaScript("window.scrollCapture.action('pause')");await delay(500);const before=await target.webContents.executeJavaScript('scrollY');await delay(750);assert.equal(await target.webContents.executeJavaScript('scrollY'),before);
   fs.writeFileSync(path.join(out,name+'-toolbar.png'),(await w.webContents.capturePage()).toPNG());const pausedHeight=(await state(w)).height;assert(await lastInput.scroll());const manual=await wait(w,s=>s.height>pausedHeight);assert.equal(manual.mode,'manual');log({name,manual});await w.webContents.executeJavaScript("window.scrollCapture.action('resume')");const resumed=await wait(w,s=>s.height>manual.height+200);log({fixed,resumed});
   await w.webContents.executeJavaScript("window.scrollCapture.action('done')");const preview=await state(w);assert(preview.png);const image=nativeImage.createFromDataURL(preview.png);const size=image.getSize();assert(size.height>r.height*d.scaleFactor);assert(Math.abs(size.width-(fixed?440:540)*d.scaleFactor)<=1);fs.writeFileSync(path.join(out,name+'.png'),image.toPNG());
   const reference=nativeImage.createFromBuffer(Buffer.from(ref.data,'base64'));let matchedOrigin=null;const expectedX=(fixed?180:80)*d.scaleFactor,expectedY=(overlap?220:120)*d.scaleFactor;for(let dx=-3;dx<=3&&!matchedOrigin;dx++)for(let dy=-2;dy<=2;dy++){const origin={x:expectedX+dx,y:expectedY+dy};if(reference.crop({...origin,...size}).toBitmap().equals(image.toBitmap())){matchedOrigin=origin;break;}}assert(matchedOrigin,'native result must match the continuous reference exactly');log({name,matchedOrigin,referencePixelEqual:true});await w.webContents.executeJavaScript("document.getElementById('result').decode()");fs.writeFileSync(path.join(out,name+'-preview.png'),(await w.webContents.capturePage()).toPNG());
   if(overlap){log({name,toolbar:captureToolbar,rect:r,target:target.getContentBounds()});await w.webContents.executeJavaScript("window.scrollCapture.action('save')").catch(e=>{if(!w.isDestroyed())throw e;});const savedImage=nativeImage.createFromPath(path.join(out,'saved.png'));assert(savedImage.toBitmap().equals(image.toBitmap()));report.cases.push({name,size,referencePixelEqual:true,savePixelEqual:true,manualGrowth:true,paused:true,resumed:true});continue;}
   // Copy closes the capture window, so tolerate only that expected IPC teardown.
   await w.webContents.executeJavaScript("window.scrollCapture.action('copy')").catch(e=>{if(!w.isDestroyed())throw e;});
   const item=(await clipboard.read()).find(i=>i.types.includes('image/png'));assert(item);const readback=nativeImage.createFromBuffer(Buffer.from(await(await item.getType('image/png')).arrayBuffer()));assert.deepEqual(readback.getSize(),size);assert(readback.toBitmap().equals(image.toBitmap()));
   report.cases.push({name,size,referencePixelEqual:true,copyPixelEqual:true,manualGrowth:true,paused:true,resumed:true});log(report.cases.at(-1));
  }
  report.passed=true;
 }catch(error){report.error=error.stack;log({error:report.error});process.exitCode=1;}
 finally{controller?.dispose();if(saved!==undefined){if(saved.length)await clipboard.write(saved).catch(()=>{});else clipboard.clear();}target?.destroy();fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2));app.exit(report.passed?0:1);}
});
