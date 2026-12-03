const {parentPort}=require('node:worker_threads');
const {Stitcher}=require('./scroll-stitch.cjs');
const stitcher=new Stitcher();
parentPort.on('message',({id,frame,finish})=>{
 try{const result=finish?stitcher.finish():stitcher.add(frame);if(!finish&&['initial','appended'].includes(result.kind))result.thumbnail=stitcher.thumbnail();parentPort.postMessage({id,result});if(finish)stitcher.clear();}
 catch{parentPort.postMessage({id,error:'Image processing failed'});}
});
