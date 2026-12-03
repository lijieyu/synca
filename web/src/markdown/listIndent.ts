import type {Command} from '@tiptap/pm/state';
import {liftListItem} from '@tiptap/pm/schema-list';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import type {Node} from '@tiptap/pm/model';

export const MAX_LIST_INDENT=8;
export const listIndent=(value:unknown):number=>typeof value==='number'&&Number.isInteger(value)?Math.max(0,Math.min(MAX_LIST_INDENT,value)):0;
export const bulletStyle=(depth:number):'disc'|'circle'|'square'=>depth===0?'disc':depth===1?'circle':'square';

export function listMarkerDecorations(doc:Node):DecorationSet{
 const decorations:Decoration[]=[];
 const walk=(node:Node,position:number,depth:number)=>{
  node.forEach((child,offset)=>{
   const pos=position+offset;
   const item=child.type.name==='listItem',effective=depth+(item?listIndent(child.attrs.indent):0);
   if(item&&node.type.name==='bulletList'&&typeof child.attrs.checked!=='boolean')decorations.push(Decoration.node(pos,pos+child.nodeSize,{style:`list-style-type:${bulletStyle(effective)}`}));
   if(child.content.size)walk(child,pos+1,item?effective+1:depth);
  });
 };
 walk(doc,0,0);return DecorationSet.create(doc,decorations);
}

/** Presentation indentation is independent of having a preceding sibling. */
export const adjustListIndent=(direction:1|-1):Command=>(state,dispatch)=>{
 const {from,to,$from,empty}=state.selection;
 const targets=new Map<number,number>();
 const collect=(position:number)=>{
  const at=state.doc.resolve(position);
  for(let depth=at.depth;depth>0;depth--)if(at.node(depth).type.name==='listItem'){
   targets.set(at.before(depth),at.node(depth).nodeSize);break;
  }
 };
 if(empty)collect($from.pos);
 else state.doc.nodesBetween(from,to,(node,pos)=>{
  if(node.isTextblock){if(pos+1<to&&pos+node.nodeSize-1>from)collect(pos+1);return false;}
 });
 // Selecting a parent also moves its children. Never add the offset twice.
 const positions:number[]=[];let selectedEnd=-1;
 for(const [pos,size] of [...targets].sort(([a],[b])=>a-b)){
  if(pos<selectedEnd)continue;
  positions.push(pos);selectedEnd=pos+size;
 }
 if(!positions.length)return false;
 if(direction===-1&&positions.every(pos=>!listIndent(state.doc.nodeAt(pos)?.attrs.indent))){
  // Existing Markdown nesting remains editable without rewriting untouched notes.
  const listDepth=Array.from({length:$from.depth},(_,i)=>$from.node(i+1).type.name).filter(name=>name==='listItem').length;
  if(listDepth>1)liftListItem(state.schema.nodes.listItem)(state,dispatch);
  return true;
 }
 const tr=state.tr;
 for(const pos of positions){const item=state.doc.nodeAt(pos)!;const indent=listIndent(listIndent(item.attrs.indent)+direction);if(indent!==listIndent(item.attrs.indent))tr.setNodeMarkup(pos,undefined,{...item.attrs,indent});}
 if(tr.docChanged)dispatch?.(tr.scrollIntoView());
 return true;
};
