import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {Stitcher} from './app/capture/scroll-stitch.cjs';
const out='/tmp/synca-scroll-crop';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:640,height:480},deviceScaleFactor:1});
 const decoder=await browser.newPage();
 async function pixels(png){const f=await decoder.evaluate(async url=>{const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const data=ctx.getImageData(0,0,c.width,c.height).data;let binary='';for(let i=0;i<data.length;i+=8192)binary+=String.fromCharCode(...data.subarray(i,i+8192));return{width:c.width,height:c.height,data:btoa(binary)};},'data:image/png;base64,'+png.toString('base64'));return{...f,data:Buffer.from(f.data,'base64')};}
 const rows=Array.from({length:35},(_,i)=>`<section style="height:97px;background:hsl(${i*43%360} 30% ${80+i%9}%)"><b>${i+1}. Synca 正文</b><p>连续内容 ${i*i+17} · No duplicated text</p></section>`).join('');
 for(const mode of ['normal','sidebar','bars','combined','floating']){
  await page.setContent(`<style>*{box-sizing:border-box}html{scrollbar-width:none}body{margin:0;font:18px system-ui}section{padding:8px 20px}aside,header,footer{position:fixed;background:#eee;padding:12px}aside{left:0;top:0;bottom:0;width:100px;z-index:2}header{top:0;left:0;right:0;height:40px}footer{bottom:0;left:0;right:0;height:30px}</style>${rows}${['sidebar','combined'].includes(mode)?'<aside>目录<br>固定侧栏</aside>':''}${['bars','combined'].includes(mode)?'<header>固定顶栏</header><footer>固定底栏</footer>':''}${mode==='floating'?'<div style="position:fixed;left:250px;top:190px;padding:25px;background:#ccc">悬浮遮挡</div>':''}`);
  await page.evaluate(()=>scrollTo(0,0));const s=new Stitcher();s.add(await pixels(await page.screenshot({path:`${out}/${mode}-before.png`})));
  await page.evaluate(()=>scrollTo(0,90));const result=s.add(await pixels(await page.screenshot({path:`${out}/${mode}-after.png`})));
  if(mode==='floating'){assert.equal(result.kind,'uncertain');continue;}
  assert.equal(result.kind,'appended',mode);assert.equal(Boolean(result.cropped),mode!=='normal');
  await page.evaluate(()=>scrollTo(0,180));assert.equal(s.add(await pixels(await page.screenshot())).kind,'appended');
  const actual=s.finish();
  const r=s.bounds||{x:0,y:0,width:640,height:480};
  await page.locator('aside,header,footer').evaluateAll(els=>els.forEach(el=>el.remove()));await page.evaluate(()=>scrollTo(0,0));
  const reference=await pixels(await page.screenshot({fullPage:true}));
  let differences=0,max=0;
  for(let y=0;y<actual.height;y++)for(let x=0;x<actual.width;x++)for(let c=0;c<4;c++){const d=Math.abs(actual.data[(y*actual.width+x)*4+c]-reference.data[((y+r.y)*reference.width+x+r.x)*4+c]);if(d){differences++;max=Math.max(max,d);}}
  assert(max<=2&&differences<actual.width*actual.height*.001,`${mode}: reference pixels max=${max}, count=${differences}`);
  const dataURL=await decoder.evaluate(f=>{const canvas=document.createElement('canvas');canvas.width=f.width;canvas.height=f.height;canvas.getContext('2d').putImageData(new ImageData(Uint8ClampedArray.from(atob(f.data),c=>c.charCodeAt(0)),f.width,f.height),0,0);return canvas.toDataURL();},{...actual,data:actual.data.toString('base64')});await fs.writeFile(`${out}/${mode}-result.png`,Buffer.from(dataURL.split(',')[1],'base64'));
  console.log(JSON.stringify({mode,result,size:{width:actual.width,height:actual.height},crop:s.bounds,maxDifference:max,differences}));
 }
}finally{await browser.close();}
