import {Selection,type Command} from '@tiptap/pm/state';
import {closeHistory} from '@tiptap/pm/history';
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

const TEXT_INDENT='    ';
/** Literal spaces preserve plain-text/Markdown copy and do not create code blocks on reload. */
export const adjustTextIndent=(direction:1|-1):Command=>(state,dispatch)=>{
 const {from,to,$from,empty}=state.selection;
 if(Array.from({length:$from.depth},(_,i)=>$from.node(i+1).type.name).some(name=>name==='tableCell'||name==='tableHeader'))return false;
 if(empty&&direction===1&&$from.parent.isTextblock){dispatch?.(closeHistory(state.tr).insertText(TEXT_INDENT).scrollIntoView());return true;}
 const edits:{from:number;to:number;text:string}[]=[];
 state.doc.nodesBetween(from,to,(node,pos)=>{
  if(['listItem','table'].includes(node.type.name))return false;
  if(!node.isTextblock)return;
  if(!empty&&pos+1>=to)return false;
  const start=pos+1,text=node.textBetween(0,node.content.size,'\n','\ufffc');
  const begin=Math.max(0,from-start),end=Math.min(text.length,to-start);
  const first=begin===0?0:text.lastIndexOf('\n',begin-1)+1;
  for(let offset=first;offset<=text.length;){
   if(offset>first&&offset>=end)break;
   if(direction===1)edits.push({from:start+offset,to:start+offset,text:TEXT_INDENT});
   else{
    // At a caret, remove spaces immediately before it first (including mid-line tabs).
    const preceding=empty?text.slice(offset,begin).match(/ {1,4}$/)?.[0].length??0:0;
    const count=preceding||text.slice(offset).match(/^(?: {1,4}|\t)/)?.[0].length||0;
    const at=preceding?begin-count:offset;
    if(count)edits.push({from:start+at,to:start+at+count,text:''});
   }
   const next=text.indexOf('\n',offset);if(next<0)break;offset=next+1;
  }
  return false;
 });
 const tr=closeHistory(state.tr);
 for(const edit of edits.reverse())tr.insertText(edit.text,edit.from,edit.to);
 if(tr.docChanged)dispatch?.(tr.scrollIntoView());
 return true; // An unindented line must not send focus to the statistics button.
};

/** One selection may span both lists and plain paragraphs; keep it one undo step. */
export const adjustEditorIndent=(direction:1|-1):Command=>(state,dispatch)=>{
 const at=state.selection.$from;
 if(Array.from({length:at.depth},(_,i)=>at.node(i+1).type.name).some(name=>name==='tableCell'||name==='tableHeader'))return false;
 let combined=closeHistory(state.tr);
 const listHandled=adjustListIndent(direction)(state,tr=>{combined=closeHistory(tr);});
 if(!state.selection.empty||!listHandled){
  const next=state.apply(combined);
  adjustTextIndent(direction)(next,tr=>{
   for(const step of tr.steps)combined.step(step);
   combined.setSelection(Selection.fromJSON(combined.doc,tr.selection.toJSON()));
  });
 }
 if(combined.docChanged)dispatch?.(combined.scrollIntoView());
 return true;
};
