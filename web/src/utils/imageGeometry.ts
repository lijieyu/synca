/** Intrinsic display width, respecting the same maxima as a standalone record image. */
export function imageDisplayWidth(width:number,height:number):number {
 return width>0&&height>0?Math.min(width,320,450*width/height):160;
}
export function imageInsertion(boxes:readonly {left:number;right:number}[],x:number):{index:number;left:number} {
 let index=boxes.findIndex(box=>x<(box.left+box.right)/2);
 if(index<0)index=boxes.length;
 const left=index===0?boxes[0]?.left??0:index===boxes.length?boxes[index-1].right:(boxes[index-1].right+boxes[index].left)/2;
 return {index,left};
}
