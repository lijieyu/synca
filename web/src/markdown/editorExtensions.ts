import {Extension,Node,InputRule,mergeAttributes,wrappingInputRule} from '@tiptap/core';
import Link from '@tiptap/extension-link';
import CodeBlock from '@tiptap/extension-code-block';
import StarterKit from '@tiptap/starter-kit';
import {BulletList,ListItem,type ListItemOptions} from '@tiptap/extension-list';
import {Table,TableRow,TableCell,TableHeader} from '@tiptap/extension-table';
import {Plugin,type Transaction} from '@tiptap/pm/state';
import {TrailingNode} from '@tiptap/extensions';
import {adjustEditorIndent,listIndent,listMarkerDecorations} from './listIndent.ts';

const IndependentListIndent=Extension.create({name:'independentListIndent',priority:1000,addKeyboardShortcuts(){return {Tab:()=>adjustEditorIndent(1)(this.editor.state,this.editor.view.dispatch),'Shift-Tab':()=>adjustEditorIndent(-1)(this.editor.state,this.editor.view.dispatch)};},addProseMirrorPlugins(){return [new Plugin({state:{init:(_,state)=>listMarkerDecorations(state.doc),apply:(tr,previous)=>tr.docChanged?listMarkerDecorations(tr.doc):previous},props:{decorations(state){return this.getState(state);}}})];}});

// Read-only search/focus transactions must not normalize and save an untouched note.
export const EditableTrailingNode=TrailingNode.extend({addProseMirrorPlugins(){
 return (this.parent?.()??[]).map(plugin=>new Plugin({...plugin.spec,appendTransaction(transactions,oldState,newState){
  if(!transactions.some(transaction=>transaction.docChanged))return null;
  return plugin.spec.appendTransaction?.call(plugin,transactions,oldState,newState);
 }}));
}});

export const ImageRow=Node.create({
 name:'imageRow',group:'block',content:'ownedImage+',isolating:true,
 parseHTML:()=>[{tag:'div[data-image-row]'}],
 renderHTML:({HTMLAttributes})=>['div',mergeAttributes(HTMLAttributes,{'data-image-row':'',class:'markdown-image-row'}),0],
});
export const OwnedImage=Node.create({
 name:'ownedImage',group:'image',inline:false,atom:true,draggable:true,
 addAttributes:()=>({src:{default:''},alt:{default:''},title:{default:null},reference:{default:null,renderHTML:()=>({})}}),
 // External HTML images never become authenticated document assets.
 parseHTML:()=>[{tag:'span[data-owned-image]',getAttrs:element=>/^synca-image:[0-9a-f-]{36}$/i.test(element.getAttribute('data-owned-image')??'')?{src:element.getAttribute('data-owned-image')}:false}],
 renderHTML:({node})=>['span',{'data-owned-image':node.attrs.src},String(node.attrs.alt||'▧')],
});
export const RawBlock=Node.create({name:'rawBlock',group:'block',atom:true,
 addAttributes:()=>({source:{default:''}}),parseHTML:()=>[],
 renderHTML:({node})=>['pre',{class:'markdown-raw'},String(node.attrs.source)],
});
const RawInline=Node.create({name:'rawInline',group:'inline',inline:true,atom:true,
 addAttributes:()=>({source:{default:''}}),parseHTML:()=>[],
 renderHTML:({node})=>['span',{class:'markdown-raw'},String(node.attrs.source)],
});
const SourceBulletList=BulletList.extend({
 addAttributes(){return {...this.parent?.(),bullet:{default:'-',parseHTML:element=>{const marker=element.getAttribute('data-bullet');return marker==='*'||marker==='+'?marker:'-';},renderHTML:attrs=>({'data-bullet':attrs.bullet})}};},
 addInputRules(){return [wrappingInputRule({find:/^\s*([-+*])\s$/,type:this.type,getAttributes:match=>({bullet:match[1]}),joinPredicate:(match,node)=>node.attrs.bullet===match[1]})];},
});
const CheckedListItem=ListItem.extend<ListItemOptions&{taskLabel:string}>({
 addOptions(){return {HTMLAttributes:{},bulletListTypeName:'bulletList',orderedListTypeName:'orderedList',...this.parent?.(),taskLabel:'Toggle task'};},
 addAttributes(){return {...this.parent?.(),indent:{default:0,parseHTML:element=>listIndent(Number(element.getAttribute('data-list-indent'))),renderHTML:attrs=>listIndent(attrs.indent)?{'data-list-indent':listIndent(attrs.indent),style:`margin-inline-start:${listIndent(attrs.indent)*1.35}em`}:{}},checked:{default:null,parseHTML:element=>element.hasAttribute('data-checked')?element.getAttribute('data-checked')==='true':null,renderHTML:attrs=>attrs.checked===null?{}:{'data-checked':String(attrs.checked)}}};},
 renderHTML({node,HTMLAttributes}){return node.attrs.checked===null?['li',HTMLAttributes,0]:['li',mergeAttributes(HTMLAttributes,{class:'task-list-item'}),['input',{type:'checkbox',...(node.attrs.checked?{checked:''}:{}),contenteditable:'false','aria-label':this.options.taskLabel}],['div',{class:'task-item-content'},0]];},
 addInputRules(){return [new InputRule({find:/^\[([ xX])\]\s$/,handler:({state,range,match})=>{
  const at=state.doc.resolve(range.from);for(let d=at.depth;d>0;d--)if(at.node(d).type.name==='listItem'){
   state.tr.delete(range.from,range.to).setNodeMarkup(at.before(d),undefined,{...at.node(d).attrs,checked:match[1]!==' '});return;
  }
 }})];},
});
const alignment={textAlign:{default:null,parseHTML:(element:HTMLElement)=>element.style.textAlign||null,renderHTML:(attrs:Record<string,unknown>)=>attrs.textAlign?{style:`text-align:${attrs.textAlign}`}:{}}};
const AlignedCell=TableCell.extend({content:'paragraph | imageRow',addAttributes(){return {...this.parent?.(),...alignment};}});
const AlignedHeader=TableHeader.extend({content:'paragraph | imageRow',addAttributes(){return {...this.parent?.(),...alignment};}});
export function editorExtensions(taskLabel='Toggle task'){return [IndependentListIndent,StarterKit.configure({codeBlock:false,bulletList:false,listItem:false,link:false,trailingNode:false}),SourceBulletList,EditableTrailingNode.configure({notAfter:['bulletList','orderedList']}),Link.extend({addAttributes(){return {...this.parent?.(),reference:{default:null,renderHTML:()=>({})}};}}).configure({openOnClick:false,isAllowedUri:(url,context)=>context.defaultValidate(url)&&/^(?:https?:\/\/|mailto:|tel:)/i.test(url)}),CodeBlock.extend({addAttributes(){return {...this.parent?.(),meta:{default:null}};}}),CheckedListItem.configure({taskLabel}),Table.configure({resizable:false}),TableRow,AlignedCell,AlignedHeader,ImageRow,OwnedImage,RawBlock,RawInline];}

/** Move a single image using ProseMirror mapping so both row grouping and undo are atomic. */
export function moveImage(tr:Transaction,from:number,rowPosition:number,mode:'inside'|'before'|'after',index:number):Transaction|null {
 if(from<0||from>=tr.doc.content.size||rowPosition<0||rowPosition>=tr.doc.content.size)return null;
 const target=tr.doc.resolve(rowPosition);
 // A cell has one flow; an edge drop means outside its top-level table, never a new cell.
 if(mode!=='inside'&&Array.from({length:target.depth},(_,i)=>target.node(i+1).type.name).some(n=>n==='tableCell'||n==='tableHeader'))rowPosition=target.before(1);
 const image=tr.doc.nodeAt(from),row=tr.doc.nodeAt(rowPosition);
 if(image?.type.name!=='ownedImage'||!row?.isBlock||mode==='inside'&&row.type.name!=='imageRow')return null;
 const resolved=tr.doc.resolve(from);if(resolved.parent.type.name!=='imageRow')return null;
 const ownRow=resolved.before();const sourceIndex=resolved.index();
 if(ownRow===rowPosition&&(mode==='inside'&&(index===sourceIndex||index===sourceIndex+1)||resolved.parent.childCount===1))return null;
 let destination=rowPosition;
 if(mode==='inside'){
  destination++;for(let i=0;i<Math.max(0,Math.min(index,row.childCount));i++)destination+=row.child(i).nodeSize;
 }else if(mode==='after')destination+=row.nodeSize;
 const removeWhole=resolved.parent.childCount===1;
 tr.delete(removeWhole?ownRow:from,removeWhole?ownRow+resolved.parent.nodeSize:from+image.nodeSize);
 const mapped=tr.mapping.map(destination,mode==='before'?-1:1);
 tr.insert(mapped,mode==='inside'?image:tr.doc.type.schema.nodes.imageRow.create(null,image));
 return tr.scrollIntoView();
}
