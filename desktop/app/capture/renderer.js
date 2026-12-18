'use strict';
const $=id=>document.getElementById(id),canvas=$('screen'),ctx=canvas.getContext('2d'),geometry=globalThis.captureGeometry,annotations=globalThis.captureAnnotations;
const ZOOM_PIXELS=15,ZOOM_SCALE=8,GAP=10,EDGE=8,DRAG_THRESHOLD=4;
let data,image,selection,hover,drag,marks=[],previewMark,mode='select',busy=false,frame=0,generation=0,pointer,error=false;
let interactive=true,pointerInside=false;
const interaction=phase=>{if(data)window.capture.interaction?.({id:data.id,phase});};
let color='#ff453a',stroke=3,fontSize=24,textDraft=null,composing=false;
const TEXT_PADDING=5,MAX_TEXT_WIDTH=320,TEXT_LINE_HEIGHT=1.3;
// Keep the I-beam and its hotspot in CSS pixels on both platforms.
const TEXT_HOTSPOT_Y=10;
const beamPath='M3 2Q6 2 6 5V15Q6 18 3 18M9 2Q6 2 6 5M6 15Q6 18 9 18';
const beamSVG=`<svg xmlns="http://www.w3.org/2000/svg" width="12" height="20" fill="none" stroke-linecap="round"><path d="${beamPath}" stroke="white" stroke-width="4"/><path d="${beamPath}" stroke="black" stroke-width="2"/></svg>`;
const TEXT_CURSOR=`url("data:image/svg+xml,${encodeURIComponent(beamSVG)}") 6 ${TEXT_HOTSPOT_Y}, text`;
const text={en:{hint:'Hover to select a window · Drag for a region · Esc to cancel',annotate:'Rectangle',arrow:'Arrow',redact:'Mosaic',text:'Text',fontSize:'Font size',textEntry:'Type text · Enter to apply · Shift+Enter for a new line',textOverflow:'Text does not fit. Shorten it or use a smaller size.',undo:'Undo',save:'Save',cancel:'Cancel',copy:'Done · Copy image',color:'Color',width:'Stroke width',error:'Could not finish. Try again.',colors:['Red','Purple','Yellow','Green','Blue','White','Black']},zh:{hint:'悬停选窗口 · 拖动选区域 · Esc 取消',annotate:'矩形标注',arrow:'箭头',redact:'马赛克',text:'文字',fontSize:'字号',textEntry:'输入文字 · 回车落字 · Shift+回车换行',textOverflow:'文字超出选区，请缩短内容或调小字号。',undo:'撤销',save:'保存',cancel:'取消',copy:'完成 · 复制图片',color:'颜色',width:'线宽',error:'操作未完成，请重试。',colors:['红','紫','黄','绿','蓝','白','黑']},'zh-Hant':{hint:'懸停選視窗 · 拖動選區域 · Esc 取消',annotate:'矩形標註',arrow:'箭頭',redact:'馬賽克',text:'文字',fontSize:'字號',textEntry:'輸入文字 · Enter 落字 · Shift+Enter 換行',textOverflow:'文字超出選區，請縮短內容或調小字號。',undo:'復原',save:'儲存',cancel:'取消',copy:'完成 · 複製圖片',color:'顏色',width:'線寬',error:'操作未完成，請重試。',colors:['紅','紫','黃','綠','藍','白','黑']}};
let labels=text.en;
const inside=(p,r)=>r&&p.x>=r.x&&p.x<=r.x+r.width&&p.y>=r.y&&p.y<=r.y+r.height;
function point(e){return{x:Math.max(0,Math.min(innerWidth,e.clientX)),y:Math.max(0,Math.min(innerHeight,e.clientY))};}
function handles(r){return[[r.x,r.y],[r.x+r.width/2,r.y],[r.x+r.width,r.y],[r.x+r.width,r.y+r.height/2],[r.x+r.width,r.y+r.height],[r.x+r.width/2,r.y+r.height],[r.x,r.y+r.height],[r.x,r.y+r.height/2]];}
function handleAt(p){return selection?handles(selection).findIndex(([x,y])=>Math.abs(x-p.x)<9&&Math.abs(y-p.y)<9):-1;}
const drawMark=(c,m)=>annotations.draw(c,m,{image,scaleX:image.naturalWidth/data.display.width,scaleY:image.naturalHeight/data.display.height});
function resizeCanvas(){const scale=devicePixelRatio,w=Math.round(innerWidth*scale),h=Math.round(innerHeight*scale);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}ctx.setTransform(scale,0,0,scale,0,0);}
function scheduleDraw(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});}
function place(element,x,y,area){
 const {left,top,right,bottom}=area??{left:0,top:0,right:innerWidth,bottom:innerHeight};
 element.style.left=Math.max(left+EDGE,Math.min(right-element.offsetWidth-EDGE,x))+'px';
 element.style.top=Math.max(top+EDGE,Math.min(bottom-element.offsetHeight-EDGE,y))+'px';
}
function magnify(){
 const visible=drag?.active&&['region','resize'].includes(drag.type)&&pointer;
 $('magnifier').hidden=!visible;if(!visible)return;
 const zoom=$('zoom'),w=zoom.clientWidth,h=zoom.clientHeight,scale=devicePixelRatio,c=zoom.getContext('2d');
 if(zoom.width!==Math.round(w*scale)||zoom.height!==Math.round(h*scale)){zoom.width=Math.round(w*scale);zoom.height=Math.round(h*scale);}
 c.setTransform(scale,0,0,scale,0,0);
 const extent=ZOOM_PIXELS*ZOOM_SCALE,offsetX=(w-extent)/2,offsetY=(h-extent)/2+parseFloat(getComputedStyle(zoom).getPropertyValue('--reticle-offset-y')),sx=image.naturalWidth/data.display.width,sy=image.naturalHeight/data.display.height;
 const x=Math.min(image.naturalWidth-1,Math.floor(pointer.x*sx)),y=Math.min(image.naturalHeight-1,Math.floor(pointer.y*sy)),half=Math.floor(ZOOM_PIXELS/2);
 c.imageSmoothingEnabled=false;c.fillStyle='#333';c.fillRect(0,0,w,h);
 c.drawImage(image,x-half,y-half,ZOOM_PIXELS,ZOOM_PIXELS,offsetX,offsetY,extent,extent);
 c.strokeStyle='#0002';c.lineWidth=1/scale;for(let i=0;i<=extent;i+=ZOOM_SCALE){c.beginPath();c.moveTo(i+offsetX+.5/scale,0);c.lineTo(i+offsetX+.5/scale,h);c.moveTo(0,i+offsetY+.5/scale);c.lineTo(w,i+offsetY+.5/scale);c.stroke();}
 $('zoom-position').textContent=`${x}, ${y} px`;
 const box=$('magnifier'),left=pointer.x+24+box.offsetWidth>innerWidth-EDGE?pointer.x-box.offsetWidth-24:pointer.x+24,top=pointer.y+24+box.offsetHeight>innerHeight-EDGE?pointer.y-box.offsetHeight-24:pointer.y+24;place(box,left,top);
}
function draw(){
 if(!image)return;ctx.clearRect(0,0,innerWidth,innerHeight);ctx.fillStyle='#0007';ctx.fillRect(0,0,innerWidth,innerHeight);const r=selection||hover;
 if(r){ctx.clearRect(r.x,r.y,r.width,r.height);ctx.save();ctx.beginPath();ctx.rect(r.x,r.y,r.width,r.height);ctx.clip();for(const m of marks)drawMark(ctx,m);if(previewMark)drawMark(ctx,previewMark);ctx.restore();ctx.strokeStyle='#b89bff';ctx.lineWidth=1;ctx.strokeRect(r.x+.5,r.y+.5,r.width,r.height);
  if(selection&&mode==='select'){ctx.fillStyle='#fff';for(const [x,y]of handles(r))ctx.fillRect(x-3,y-3,6,6);}
  const pixel=geometry.pixels(r,{width:image.naturalWidth,height:image.naturalHeight},data.display);$('size').textContent=`${pixel.width} × ${pixel.height} px`;$('size').hidden=false;place($('size'),r.x,r.y>=32?r.y-30:r.y+8);
 }else $('size').hidden=true;
 const changingSelection=drag?.active&&drag.type!=='annotation';
 $('toolbar').hidden=!selection||!!changingSelection;$('annotation-options').hidden=!selection||!!changingSelection||!['annotate','arrow','text'].includes(mode);$('hint').hidden=!error;controls();
 if(selection&&!drag?.active){const bar=$('toolbar'),options=$('annotation-options');
  // Place the primary toolbar independently of annotation options, so toggling never moves it.
  const area=data.work??geometry.workBounds(data.display);
  const below=selection.y+selection.height+GAP;
  const fitsBelow=below+bar.offsetHeight<=area.bottom-EDGE;
  const fitsInside=selection.height>=bar.offsetHeight+2*GAP&&selection.width>=bar.offsetWidth+2*GAP;
  const y=fitsBelow?below:fitsInside?selection.y+selection.height-bar.offsetHeight-GAP:selection.y-bar.offsetHeight-GAP;
  const right=selection.x+selection.width-(fitsBelow?0:GAP);
  place(bar,right-bar.offsetWidth,y,area);
  const top=parseFloat(bar.style.top),optionsBelow=top+bar.offsetHeight+6;
  const above=top-options.offsetHeight-6;
  const useAbove=above>=area.top+EDGE&&(!fitsBelow||optionsBelow+options.offsetHeight>area.bottom-EDGE);
  place(options,right-options.offsetWidth,useAbove?above:optionsBelow,area);
 }
 magnify();
}
function textLines(value){
 // Let Chromium choose legal line breaks, including CJK punctuation, just as the textarea does.
 const mirror=$('text-measure');mirror.style.font=annotations.font(fontSize);mirror.style.lineHeight=TEXT_LINE_HEIGHT;mirror.style.width=(textDraft.width-2*TEXT_PADDING)+'px';mirror.textContent=value;
 const lines=[''];let top=null;
 for(const {segment,index} of annotations.segments(value)){
  if(segment==='\n'){lines.push('');top=null;continue;}
  const range=document.createRange();range.setStart(mirror.firstChild,index);range.setEnd(mirror.firstChild,index+segment.length);const nextTop=range.getBoundingClientRect().top;
  if(top!==null&&Math.abs(nextTop-top)>.5)lines.push('');lines[lines.length-1]+=segment;top=nextTop;
 }
 mirror.textContent='';return lines.map(line=>line.trimEnd());
}
function textLayout(){
 if(!textDraft)return null;ctx.save();ctx.font=annotations.font(fontSize);
 const lines=textLines($('text-input').value);
 const width=Math.max(1,...lines.map(line=>ctx.measureText(line).width));ctx.restore();
 return{type:'text',x:textDraft.x+TEXT_PADDING,y:textDraft.y+TEXT_PADDING,width,height:lines.length*fontSize*TEXT_LINE_HEIGHT,lines,fontSize,lineHeight:fontSize*TEXT_LINE_HEIGHT,color,stroke};
}
function inputError(){error=true;$('hint').textContent=labels.textOverflow;scheduleDraw();}
function resizeText(){
 if(!textDraft)return;const editor=$('text-input'),layout=textLayout();
 editor.style.font=annotations.font(fontSize);editor.style.lineHeight=TEXT_LINE_HEIGHT;editor.style.color=color;editor.style.background=['#ffffff','#ffd60a','#30d158'].includes(color)?'#242529eb':'#ffffffeb';
 editor.style.height=Math.min(layout.height+2*TEXT_PADDING,selection.y+selection.height-textDraft.y)+'px';
}
function discardText(){textDraft=null;composing=false;$('text-input').hidden=true;$('text-input').value='';error=false;$('hint').textContent=labels.hint;}
function commitText(){
 if(!textDraft)return true;if(composing)return false;const editor=$('text-input');
 if(editor.value.trim()){
  const mark=textLayout();
  if(marks.length>=500||mark.x+mark.width>selection.x+selection.width||mark.y+mark.height>selection.y+selection.height){inputError();editor.focus();return false;}
  marks.push(mark);
 }
 discardText();scheduleDraw();return true;
}
function startText(p){
 const minHeight=fontSize*TEXT_LINE_HEIGHT+2*TEXT_PADDING;
 if(selection.width<48||selection.height<minHeight){inputError();return;}
 const x=Math.max(selection.x,Math.min(p.x,selection.x+selection.width-48));
 const y=Math.max(selection.y,Math.min(p.y-TEXT_HOTSPOT_Y,selection.y+selection.height-minHeight));
 textDraft={x,y,width:Math.min(MAX_TEXT_WIDTH,selection.x+selection.width-x)};
 const editor=$('text-input');editor.value='';editor.style.left=x+'px';editor.style.top=y+'px';editor.style.width=textDraft.width+'px';editor.hidden=false;resizeText();editor.focus();
}
$('text-input').addEventListener('input',()=>{const editor=$('text-input');if(!composing&&editor.value.includes('\t')){const start=editor.value.slice(0,editor.selectionStart).replace(/\t/g,'    ').length,end=editor.value.slice(0,editor.selectionEnd).replace(/\t/g,'    ').length;editor.value=editor.value.replace(/\t/g,'    ');editor.setSelectionRange(start,end);}error=false;$('hint').textContent=labels.hint;resizeText();scheduleDraw();});
$('text-input').addEventListener('compositionstart',()=>{composing=true;});$('text-input').addEventListener('compositionend',()=>{composing=false;resizeText();});
function updateDrag(p){
 if(!drag.active){
  if(Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<DRAG_THRESHOLD)return;
  drag.active=true;
  if(drag.type==='region'){selection=null;marks=[];setMode('select');}
 }
 if(drag.type==='region')selection=geometry.rect(drag.start,p,data.display);
 else if(drag.type==='annotation'){
  if(mode==='arrow')previewMark=annotations.arrow(drag.start,p,color,stroke);
  else{
   const rect=geometry.rect(drag.start,p,data.display);
   previewMark=mode==='redact'?{...rect,type:'redact',color:'#000000',stroke}:annotations.rectangle(rect,color,stroke);
  }
 }
 else if(drag.type==='resize'){
  const old=drag.original,index=drag.handle;let left=old.x,right=old.x+old.width,top=old.y,bottom=old.y+old.height;
  if([0,6,7].includes(index))left=p.x;if([2,3,4].includes(index))right=p.x;if([0,1,2].includes(index))top=p.y;if([4,5,6].includes(index))bottom=p.y;
  selection=geometry.rect({x:left,y:top},{x:right,y:bottom},data.display);
 }else if(drag.type==='move'){
  const old=drag.original;selection={...old,x:Math.max(0,Math.min(innerWidth-old.width,old.x+p.x-drag.start.x)),y:Math.max(0,Math.min(innerHeight-old.height,old.y+p.y-drag.start.y))};
  marks=drag.marks.map(m=>annotations.translate(m,selection.x-old.x,selection.y-old.y));
 }
}
function enterDisplay(){
 if(pointerInside)return;
 pointerInside=true;interaction('focus');
}
function leaveDisplay(){
 pointerInside=false;
 if(selection||drag||!hover)return;
 hover=null;pointer=null;scheduleDraw();
}
window.capture.onLeave?.(id=>{if(data?.id===id)leaveDisplay();});
canvas.addEventListener('pointerleave',leaveDisplay);
canvas.addEventListener('pointerenter',e=>{
 if(!interactive||busy||!image)return;
 enterDisplay();
 if(!selection&&!drag){
  const p=point(e);
  hover=geometry.windowAt({x:p.x+data.display.x,y:p.y+data.display.y},data.windows,data.display);
  scheduleDraw();
 }
});
canvas.addEventListener('pointermove',e=>{
 if(!data||!image||busy||!interactive)return;
 if(!drag&&!selection)enterDisplay();
 const p=point(e);pointer=p;
 if(!drag){if(!selection){hover=geometry.windowAt({x:p.x+data.display.x,y:p.y+data.display.y},data.windows,data.display);scheduleDraw();}
  const handle=mode==='select'?handleAt(p):-1;canvas.style.cursor=inside(p,selection)&&mode==='text'?TEXT_CURSOR:handle>=0?['nwse-resize','ns-resize','nesw-resize','ew-resize'][handle%4]:inside(p,selection)&&mode==='select'?'move':'crosshair';return;}
 updateDrag(p);scheduleDraw();
});
canvas.addEventListener('pointerdown',e=>{
 if(!data||!image||busy||!interactive||e.button!==0)return;interaction('claim');const p=point(e);pointer=p;if(!commitText())return;if(mode==='text'&&inside(p,selection)){e.preventDefault();startText(p);return;}canvas.setPointerCapture(e.pointerId);error=false;$('hint').textContent=labels.hint;
 const before={selection:selection&&{...selection},hover: hover&&{...hover},marks:marks.map(m=>({...m})),mode};
 const handle=handleAt(p);
 if(handle>=0&&mode==='select')drag={type:'resize',handle,original:{...selection},start:p};
 else if(inside(p,selection)&&['annotate','arrow','redact'].includes(mode))drag={type:'annotation',start:p};
 else if(inside(p,selection))drag={type:'move',original:{...selection},marks:marks.map(m=>({...m})),start:p};
 else {const target=geometry.windowAt({x:p.x+data.display.x,y:p.y+data.display.y},data.windows,data.display);drag={type:'region',start:p,hover:target};}
 drag.before=before;drag.active=false;
 scheduleDraw();
});
canvas.addEventListener('pointerup',e=>{
 if(!drag)return;const p=point(e);updateDrag(p);
 if(drag.type==='region'&&!drag.active){selection=drag.hover||null;marks=[];setMode('select');}
 if(previewMark&&previewMark.width>=2&&previewMark.height>=2&&marks.length<500)marks.push(previewMark);
 previewMark=null;drag=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);if(selection&&(selection.width<2||selection.height<2))selection=null;if(!selection)interaction('release');scheduleDraw();
});
canvas.addEventListener('pointercancel',()=>{
 if(drag){selection=drag.before.selection;hover=drag.before.hover;marks=drag.before.marks;setMode(drag.before.mode);}
 drag=null;previewMark=null;if(!selection)interaction('release');scheduleDraw();
});
canvas.addEventListener('dblclick',e=>{if(mode!=='text'&&!textDraft&&inside(point(e),selection)&&!busy&&!drag){e.preventDefault();void finish('copy');}});
function setMode(next){if(!commitText())return;mode=next;$('strokes').hidden=next==='text';$('font-sizes').hidden=next!=='text';for(const id of ['annotate','arrow','text','redact'])$(id).setAttribute('aria-pressed',String(next===id));scheduleDraw();}
for(const id of ['annotate','arrow','text','redact'])$(id).onclick=()=>setMode(mode===id?'select':id);$('undo').onclick=()=>{if(!commitText())return;marks.pop();scheduleDraw();};$('cancel').onclick=()=>{if(!busy)window.capture.cancel();};
function applyStyle(style){
 ({color,stroke,fontSize}=style);
 for(const [group,key,current] of [['colors','color',color],['strokes','stroke',stroke],['font-sizes','font',fontSize]]){
  for(const item of $(group).children)item.setAttribute('aria-pressed',String(item.dataset[key]===String(current)));
 }
 resizeText();
 if(textDraft)$('text-input').focus();
}
function chooseStyle(patch){
 if(!interactive||!data||busy)return;
 applyStyle({color,stroke,fontSize,...patch});
 window.capture.saveStyle?.({id:data.id,color,stroke,fontSize});
}
for(const b of document.querySelectorAll('[data-color]')){b.style.setProperty('--swatch',b.dataset.color);b.onclick=()=>chooseStyle({color:b.dataset.color});}
for(const b of document.querySelectorAll('[data-stroke]')){b.style.setProperty('--stroke',b.dataset.stroke+'px');b.onclick=()=>chooseStyle({stroke:Number(b.dataset.stroke)});}
for(const b of document.querySelectorAll('[data-font]'))b.onclick=()=>chooseStyle({fontSize:Number(b.dataset.font)});
function controls(){
 for(const b of document.querySelectorAll('button'))b.disabled=busy;$('undo').disabled=busy||!marks.length;$('scroll').disabled=!data?.scrollAllowed||busy||marks.length>0||!!textDraft||!selection||selection.width<32||selection.height<64;}
async function finish(action){
 if(!selection||busy||drag||!commitText())return;const token=generation;busy=true;controls();
 try{const crop=geometry.pixels(selection,{width:image.naturalWidth,height:image.naturalHeight},data.display);const output=document.createElement('canvas');output.width=crop.width;output.height=crop.height;const c=output.getContext('2d');c.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,crop.width,crop.height);
  // Use the exact floored crop origin, including fractional Retina selections.
  c.translate(-crop.x,-crop.y);c.scale(image.naturalWidth/data.display.width,image.naturalHeight/data.display.height);for(const m of marks)drawMark(c,m);
  // IPC metadata contains only visible intersections; pixels retain the original clipped strokes.
  const result=await window.capture.finish({action,rect:selection,marks:marks.map(mark=>({color:mark.color,stroke:mark.stroke,...geometry.intersection(mark,selection)})).filter(mark=>mark.width>=1&&mark.height>=1),png:output.toDataURL('image/png')});if(result?.error&&token===generation)error=true;
 }catch{if(token===generation)error=true;}
 finally{if(token===generation){busy=false;controls();$('hint').textContent=error?labels.error:labels.hint;scheduleDraw();}}
}
$('scroll').onclick=async()=>{if(!data?.scrollAllowed||busy||!selection||marks.length||textDraft||selection.width<32||selection.height<64)return;const token=generation;busy=true;controls();try{const result=await window.capture.scroll({rect:selection,marks:[]});if(result?.error&&token===generation)error=true;}catch{if(token===generation)error=true;}finally{if(token===generation){busy=false;controls();$('hint').textContent=labels.error;scheduleDraw();}}};
$('save').onclick=()=>void finish('save');$('copy').onclick=()=>void finish('copy');
function escape(){if(!image||busy||composing)return;if(textDraft){discardText();scheduleDraw();}else window.capture.cancel();}
window.capture.onEscape?.(escape);
window.capture.onInteractive?.(value=>{
 interactive=value;
 if(!value){pointerInside=false;selection=hover=drag=previewMark=null;marks=[];discardText();canvas.style.cursor='default';}else canvas.style.cursor='crosshair';
 scheduleDraw();
});
document.addEventListener('keydown',e=>{if(!image||e.isComposing||e.keyCode===229||composing)return;if(textDraft){if(e.key==='Escape'){e.preventDefault();discardText();scheduleDraw();return;}if(e.key==='Enter'){if(!e.shiftKey){e.preventDefault();commitText();}return;}if(!((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'))return;}if(e.key==='Escape'){e.preventDefault();if(!busy)window.capture.cancel();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void finish('save');}else if(e.key==='Enter'&&document.activeElement.tagName!=='BUTTON'){e.preventDefault();void finish('copy');}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(!busy){marks.pop();scheduleDraw();}}});
window.addEventListener('resize',()=>{resizeCanvas();scheduleDraw();});
function reset(){pointerInside=false;$('scroll').hidden=true;interactive=true;canvas.style.cursor='crosshair';document.activeElement?.blur?.();discardText();generation++;if(frame)cancelAnimationFrame(frame);frame=0;data=image=selection=hover=drag=previewMark=pointer=null;marks=[];busy=error=false;mode='select';for(const id of ['annotate','arrow','text','redact'])$(id).setAttribute('aria-pressed','false');$('strokes').hidden=false;$('font-sizes').hidden=true;$('background').removeAttribute('src');$('zoom').getContext('2d').clearRect(0,0,120,120);$('zoom-position').textContent='';ctx.clearRect(0,0,innerWidth,innerHeight);for(const id of ['toolbar','annotation-options','magnifier','hint','size'])$(id).hidden=true;document.body.dataset.ready='false';controls();}
async function prepare(payload){
 if(!payload)return;reset();const token=generation;data=payload;labels=text[payload.language]||text.en;document.documentElement.lang=payload.language;
 if(payload.annotationStyle)applyStyle(payload.annotationStyle);
 $('scroll').hidden=payload.scrollAllowed!==true;
 $('scroll').title=payload.language==='en'?'Scrolling capture (unannotated region)':payload.language==='zh-Hant'?'長截圖（未標註區域）':'长截图（未标注区域）';$('scroll').setAttribute('aria-label',$('scroll').title);
 const mac=payload.platform==='macOS',keys={undo:mac?'⌘Z':'Ctrl+Z',save:mac?'⌘S':'Ctrl+S',cancel:'Esc',copy:'Enter'};
 for(const id of ['annotate','arrow','text','redact','undo','save','cancel','copy']){const label=labels[id]+(keys[id]?` (${keys[id]})`:'');$(id).setAttribute('aria-label',label);$(id).title=label;}
 $('text-input').setAttribute('aria-label',labels.textEntry);$('text-input').placeholder=labels.textEntry;$('font-sizes').setAttribute('aria-label',labels.fontSize);for(const b of $('font-sizes').children)b.setAttribute('aria-label',`${labels.fontSize} ${b.dataset.font}`);
 $('colors').setAttribute('aria-label',labels.color);$('strokes').setAttribute('aria-label',labels.width);[...$('colors').children].forEach((b,i)=>{b.title=labels.colors[i];b.setAttribute('aria-label',b.title);});for(const b of $('strokes').children)b.setAttribute('aria-label',`${labels.width} ${b.dataset.stroke}`);
 $('hint').textContent=labels.hint;canvas.setAttribute('aria-label',labels.hint);
 try{const decoded=new Image();decoded.src=payload.png;await decoded.decode();if(token!==generation)return;image=decoded;$('background').src=payload.png;data={...payload,png:undefined};hover=geometry.windowAt(payload.cursor,payload.windows,payload.display);resizeCanvas();draw();document.body.dataset.ready='true';await window.capture.ready?.(payload.id);}
 catch{if(token===generation)window.capture.cancel();}
}
window.capture.onPrepare?.(prepare);window.capture.onReset?.(reset);window.capture.load().then(prepare).catch(()=>window.capture.cancel());
