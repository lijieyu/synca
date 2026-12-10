import {toMarkdown,defaultHandlers} from 'mdast-util-to-markdown';
import {gfmToMarkdown} from 'mdast-util-gfm';
import type {Root,PhrasingContent,Parent} from 'mdast';
import {parseMarkdown,type MarkdownNode} from './parse.ts';

export interface EditorMark {type:string;attrs?:Record<string,unknown>}
interface Underline extends Parent {type:'underline';children:PhrasingContent[]}
declare module 'mdast' {interface PhrasingContentMap {underline:Underline} interface RootContentMap {underline:Underline}}
export interface EditorNode {type:string;attrs?:Record<string,unknown>;content?:EditorNode[];text?:string;marks?:EditorMark[]}
export const isOwnedImage=(url:unknown):url is string=>typeof url==='string'&&/^synca-image:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url);
const markTypes:Record<string,string>={strong:'bold',emphasis:'italic',delete:'strike',underline:'underline'};

/** Reuse the reader's safe CommonMark interpretation; never parse saved HTML into DOM. */
export function markdownToEditor(source:string):EditorNode {
 const containsImage=(node:MarkdownNode):boolean=>node.type==='image'||Boolean(node.children?.some(containsImage));
 function inline(node:MarkdownNode,marks:EditorMark[]=[]):EditorNode[] {
  if(node.type==='sourceInline'||node.type==='html')return [{type:'rawInline',attrs:{source:node.source??node.value??''},marks}];
  // Image rows cannot carry outer links or emphasis. Keep the full compound inline source inert.
  if(node.position && (node.type==='link'||markTypes[node.type]) && containsImage(node))
   return [{type:'rawInline',attrs:{source:source.slice(node.position.start.offset,node.position.end.offset)}}];
  if(markTypes[node.type])return (node.children??[]).flatMap(n=>inline(n,[...marks,{type:markTypes[node.type]}]));
  if(node.type==='link')return (node.children??[]).flatMap(n=>inline(n,[...marks,{type:'link',attrs:{href:node.url,title:node.title??null,reference:node.reference??null}}]));
  if(node.type==='inlineCode')return node.value?[{type:'text',text:node.value,marks:[...marks,{type:'code'}]}]:[];
  if(node.type==='break')return [{type:'hardBreak'}];
  if(node.type==='image')return isOwnedImage(node.url)?[{type:'ownedImage',attrs:{src:node.url,alt:node.alt??'',title:node.title??null,reference:node.reference??null}}]:[{type:'rawInline',attrs:{source:node.source??node.alt??''}}];
  if(node.value)return [{type:'text',text:node.value,...(marks.length?{marks}:{})}];
  return (node.children??[]).flatMap(n=>inline(n,marks));
 }
 function textBlocks(node:MarkdownNode):EditorNode[] {
  const children=(node.children??[]).flatMap(n=>node.type==='heading'&&n.type==='image'
   ? [{type:'rawInline',attrs:{source:n.source}}] : inline(n));
  if(!children.some(n=>n.type==='ownedImage'))return [{type:node.type==='heading'?'heading':'paragraph',...(node.type==='heading'?{attrs:{level:node.depth??1}}:{}),content:children}];
  const blocks:EditorNode[]=[];let run:EditorNode[]=[];let images=false;
  const flush=()=>{if(run.length&&!( !images&&run.every(n=>n.type==='text'&&!n.text?.trim())))blocks.push({type:images?'imageRow':'paragraph',content:run});run=[];};
  for(const child of children){
   const image=child.type==='ownedImage';
   if(images&&child.type==='text'&&!child.text?.trim())continue;
   if(image!==images){flush();images=image;}
   run.push(child);
  }
  flush();return blocks;
 }
 function block(node:MarkdownNode):EditorNode[] {
  const children=()=> (node.children??[]).flatMap(block);
  switch(node.type){
   case 'paragraph':case 'heading':return textBlocks(node);
   case 'blockquote':return [{type:'blockquote',content:children()}];
   case 'list':return [{type:node.ordered?'orderedList':'bulletList',attrs:node.ordered?{start:node.start??1}:{bullet:node.bullet??'-'},content:children()}];
   case 'listItem':{const content=children();if(content[0]?.type!=='paragraph')content.unshift({type:'paragraph'});return [{type:'listItem',attrs:{checked:node.checked??null,indent:node.indent??0},content}];}
   case 'code':return [{type:'codeBlock',attrs:{language:node.lang??null,meta:node.meta??null},content:node.value?[{type:'text',text:node.value}]:[]}];
   case 'thematicBreak':return [{type:'horizontalRule'}];
   case 'table':return [{type:'table',content:(node.children??[]).map((row,index)=>({type:'tableRow',content:(row.children??[]).map((cell,column)=>({type:index===0?'tableHeader':'tableCell',attrs:{textAlign:node.align?.[column]??null},content:cellBlocks(cell)}))}))}];
   case 'sourceBlock':return [{type:'rawBlock',attrs:{source:node.source??''}}];
   case 'html':return [{type:'rawBlock',attrs:{source:node.value??''}}];
   default:return node.value?[{type:'paragraph',content:[{type:'text',text:node.value}]}]:children();
  }
 }
 function cellBlocks(cell:MarkdownNode):EditorNode[]{
  const blocks=textBlocks(cell);
  // GFM cells have one inline flow. Mixed image/text source stays lossless and literal.
  return blocks.length===1?blocks:[{type:'paragraph',content:(cell.children??[]).flatMap(child=>{const nodes=inline(child);return nodes.some(n=>n.type==='ownedImage')?[{type:'rawInline',attrs:{source:source.slice(child.position?.start.offset,child.position?.end.offset)}}]:nodes;})}];
 }
 const content=parseMarkdown(source,true).children.flatMap(block);
 return {type:'doc',content:content.length?content:[{type:'paragraph'}]};
}

type MD={type:string;children?:MD[];value?:string;[key:string]:unknown};
/** Serialize semantics rather than DOM. Unknown nodes fail loudly instead of erasing content. */
export function editorToMarkdown(doc:EditorNode,options:{clipboard?:boolean}={}):string {
 function node(n:EditorNode):MD {
  const children=()=> (n.content??[]).map(node);
  switch(n.type){
   case 'doc':return {type:'root',children:children()};
   case 'text':{
    let out:MD={type:'text',value:n.text??''};
    for(const mark of [...(n.marks??[])].reverse()){
     if(mark.type==='code'){out={type:'inlineCode',value:n.text??''};continue;}
     if(mark.type==='underline'){out={type:'underline',children:[out]};continue;}
     const type=({bold:'strong',italic:'emphasis',strike:'delete',link:'link'} as Record<string,string>)[mark.type];
     if(type)out=type==='link'&&mark.attrs?.reference?{type:'linkReference',children:[out],...(mark.attrs.reference as Record<string,unknown>)}:{type,children:[out],...(type==='link'?{url:mark.attrs?.href,title:mark.attrs?.title??null}:{})};
    }
    return out;
   }
   case 'paragraph':return {type:'paragraph',children:children()};
   case 'heading':return {type:'heading',depth:n.attrs?.level??1,children:children()};
   case 'blockquote':return {type:'blockquote',children:children()};
   case 'bulletList':case 'orderedList':return {type:'list',ordered:n.type==='orderedList',bullet:n.attrs?.bullet??'-',start:n.type==='orderedList'?n.attrs?.start??1:null,spread:false,children:children()};
   case 'listItem':{
    const content=children(),indent=typeof n.attrs?.indent==='number'?Math.max(0,Math.min(8,Math.floor(n.attrs.indent))):0;
    if(indent&&!options.clipboard&&content[0]?.type==='paragraph')content[0].children=[{type:'text',value:'\u2003'.repeat(indent)},...(content[0].children??[])];
    return {type:'listItem',indent,checked:typeof n.attrs?.checked==='boolean'?n.attrs.checked:null,spread:false,children:content};
   }
   case 'codeBlock':return {type:'code',lang:n.attrs?.language??null,meta:n.attrs?.meta??null,value:(n.content??[]).map(c=>c.text??'').join('')};
   case 'horizontalRule':return {type:'thematicBreak'};
   case 'hardBreak':return {type:'break'};
   case 'imageRow':return {type:'paragraph',children:children().flatMap((c,i)=>i?[{type:'text',value:' '},c]:[c])};
   case 'ownedImage':return n.attrs?.reference?{type:'imageReference',...(n.attrs.reference as Record<string,unknown>),alt:n.attrs?.alt??''}:{type:'image',url:n.attrs?.src,alt:n.attrs?.alt??'',title:n.attrs?.title??null};
   case 'rawInline':{
    let out:MD={type:'html',value:String(n.attrs?.source??'')};
    for(const mark of [...(n.marks??[])].reverse()){const type=({bold:'strong',italic:'emphasis',strike:'delete',underline:'underline'} as Record<string,string>)[mark.type];if(type)out={type,children:[out]};}
    return out;
   }
   case 'rawBlock':return {type:'html',value:String(n.attrs?.source??'')};
   case 'table':return {type:'table',align:(n.content?.[0]?.content??[]).map(c=>c.attrs?.textAlign??null),children:children()};
   case 'tableRow':return {type:'tableRow',children:children()};
   case 'tableCell':case 'tableHeader':
    if(n.content?.length!==1||!['paragraph','imageRow'].includes(n.content[0].type))throw new Error('Unsupported table cell blocks');
    return {type:'tableCell',children:(n.content??[]).flatMap((c,i)=>[...(i?[{type:'text',value:' '}]:[]),...(c.content??[]).flatMap((child,j)=>[...(c.type==='imageRow'&&j?[{type:'text',value:' '}]:[]),node(child)])])};
   default:throw new Error(`Unsupported editor node: ${n.type}`);
  }
 }
 let result=toMarkdown(node(doc) as unknown as Root,{extensions:[gfmToMarkdown()],bullet:'-',emphasis:'*',strong:'*',fences:true,
  // Different bullet markers may delimit adjacent lists, but do not represent
  // an empty paragraph. Avoid adding a blank line just for that boundary.
  join:[(left,right)=>left.type==='list'&&right.type==='list'&&!left.ordered&&!right.ordered?0:undefined],
  handlers:{list:(n,parent,state,info)=>{
   if(n.ordered)return defaultHandlers.list(n,parent,state,info);
   const previous=state.options.bullet;
   const marker=(n as unknown as MD).bullet;
   state.options.bullet=marker==='*'||marker==='+'?marker:'-';
   state.bulletLastUsed=undefined;
   try{return defaultHandlers.list(n,parent,state,info);}finally{state.options.bullet=previous;}
  },listItem:(n,parent,state,info)=>{const value=defaultHandlers.listItem(n,parent,state,info),indent=Number((n as unknown as MD).indent)||0;return options.clipboard&&indent?value.split('\n').map(line=>line?'  '.repeat(indent)+line:line).join('\n'):value;},html:(n,_parent,state)=>state.stack.includes('tableCell')?String((n as {value:string}).value).replace(/(?<!\\)\|/g,'\\|').replace(/\r?\n/g,'&#xA;'):String((n as {value:string}).value),underline:(n,_parent,state,info)=>'<u>'+state.containerPhrasing(n as never,info)+'</u>'},
 }).replace(/\n$/,'');
 // The serializer trims one trailing newline. Encode trailing empty paragraphs
 // explicitly using the same two-newline-per-paragraph convention as gaps.
 const blocks=doc.content??[];
 let trailing=0;
 for(let i=blocks.length-1;i>=0&&blocks[i].type==='paragraph'&&!blocks[i].content?.length;i--)trailing++;
 if(blocks.length===1&&trailing===1)return '';
 if(trailing)result=result.replace(/\n*$/,'')+'\n'.repeat(2*trailing);
 return result;
}
