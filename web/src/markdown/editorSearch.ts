import {Extension} from '@tiptap/core';
import type {Node as DocumentNode} from '@tiptap/pm/model';
import {Plugin,PluginKey} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {findTextRanges,type MatchRange} from '../utils/noteSearch.ts';
export {findTextRanges} from '../utils/noteSearch.ts';
interface EditorMatch extends MatchRange {node?:boolean}
export function findEditorMatches(doc:DocumentNode,query:string):EditorMatch[] {
 const matches:EditorMatch[]=[];
 doc.descendants((block,pos)=>{
  if(block.type.name==='rawBlock'||block.type.name==='ownedImage'){
   const text=String(block.attrs.source??block.attrs.alt??'');
   for(const _ of findTextRanges(text,query))matches.push({from:pos,to:pos+block.nodeSize,node:true});
   return false;
  }
  if(!block.isTextblock)return;
  let text='';const starts:number[]=[],ends:number[]=[];
  block.descendants((node,offset)=>{
   const value=node.isText?node.text!:node.type.name==='rawInline'?String(node.attrs.source):node.type.name==='hardBreak'?'\n':'';
   for(let i=0;i<value.length;i++){starts.push(pos+1+offset+(node.isText?i:0));ends.push(pos+1+offset+(node.isText?i+1:node.nodeSize));}
   text+=value;
  });
  for(const range of findTextRanges(text,query))matches.push({from:starts[range.from],to:ends[range.to-1]});
  return false;
 });
 return matches;
}
interface SearchState {query:string;index:number;matches:EditorMatch[]}
export const noteSearchKey=new PluginKey<SearchState>('noteSearch');
export const NoteSearch=Extension.create({name:'noteSearch',addProseMirrorPlugins(){return [new Plugin<SearchState>({
 key:noteSearchKey,
 state:{init:()=>({query:'',index:0,matches:[]}),apply(tr,previous){
  const change=tr.getMeta(noteSearchKey) as {query?:string;index?:number}|undefined;
  if(!change&&!tr.docChanged)return previous;
  const query=change?.query??previous.query;
  const matches=query?findEditorMatches(tr.doc,query):[];
  const requested=change?.index??(query===previous.query?previous.index:0);
  return {query,matches,index:matches.length?((requested%matches.length)+matches.length)%matches.length:0};
 }},
 props:{decorations(state){
  const search=noteSearchKey.getState(state);
  return DecorationSet.create(state.doc,search?.matches.map((range,index)=>(range.node?Decoration.node:Decoration.inline)(range.from,range.to,{class:index===search.index?'note-match note-match-current':'note-match','data-note-match':index===search.index?'current':'other'}))??[]);
 }},
 })];}});
