// Stability is only a scheduling gate, never permission to accept a stitch.
// Sample a bounded grid; tolerate AA noise and a tiny caret/spinner, not scrolling.
function stableFrames(a,b){
 if(!a||!b)return false;
 if(!a.data||!b.data)return a.signature===b.signature;
 if(a.width!==b.width||a.height!==b.height)return false;
 if(a.signature&&a.signature===b.signature)return true;
 const columns=Math.min(320,a.width),rows=Math.min(200,a.height);let changed=0,total=0;
 for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
  const i=(Math.floor(y*a.height/rows)*a.width+Math.floor(x*a.width/columns))*4;
  const error=Math.max(...[0,1,2].map(c=>Math.abs(a.data[i+c]-b.data[i+c])));
  total+=Math.max(0,error-2);if(error>12)changed++;
 }
 return changed/(rows*columns)<=0.001&&total/(rows*columns)<=0.4;
}
module.exports={stableFrames};
