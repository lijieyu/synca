const {parentPort}=require('node:worker_threads');
const {Stitcher}=require('./scroll-stitch.cjs');
const stitcher=new Stitcher();
parentPort.on('message',({id,frame,finish})=>{
 try{const result=finish?stitcher.finish():stitcher.add(frame);parentPort.postMessage({id,result});if(finish)stitcher.clear();}
 catch{parentPort.postMessage({id,error:'Image processing failed'});}
});
