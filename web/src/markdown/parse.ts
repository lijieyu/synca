import {fromMarkdown} from 'mdast-util-from-markdown';
import {gfmFromMarkdown} from 'mdast-util-gfm';
import {gfm} from 'micromark-extension-gfm';
import type {Root,RootContent,PhrasingContent,Definition} from 'mdast';

export interface MarkdownNode {
 type:string;
 children?:MarkdownNode[];
 value?:string;
 depth?:number;
 ordered?:boolean;
 start?:number;
 checked?:boolean;
 indent?:number;
 taskOffset?:number;
 align?:('left'|'right'|'center'|null)[];
 url?:string;
 title?:string;
 alt?:string;
 lang?:string;
 meta?:string;
 source?:string;
 reference?:{identifier:string;label?:string;referenceType:"shortcut"|"collapsed"|"full"};
 position?:{start:{offset:number};end:{offset:number}};
}
export interface MarkdownDocument {version:1;type:'root';plain:boolean;children:MarkdownNode[]}
const options={extensions:[gfm()],mdastExtensions:[gfmFromMarkdown()]};
const safeLink=(url:string)=>/^(?:https?:\/\/|mailto:|tel:)/i.test(url);
type InputNode=Root|RootContent|PhrasingContent;

/** Pure CommonMark/GFM parser shared by React and the bundled JavaScriptCore runtime. */
export function parseMarkdown(source:string,editing=false):MarkdownDocument {
 try{return parseDocument(source,editing);}catch{
  // Malformed/deep documents must never take down a feed row or discard editable source.
  return {version:1,type:'root',plain:true,children:[{type:'paragraph',children:[{type:'text',value:source}]}]};
 }
}
function parseDocument(source:string,editing:boolean):MarkdownDocument {
 const tree=fromMarkdown(source,options);
 const definitions=new Map<string,Definition>();
 function collect(node:InputNode,depth=0){
  if(depth>128)throw new RangeError('Markdown nesting limit');
  if(node.type==='definition'&&!definitions.has(node.identifier.toUpperCase()))definitions.set(node.identifier.toUpperCase(),node);
  if('children' in node)node.children.forEach(child=>collect(child,depth+1));
 }
 collect(tree);
 function normalize(node:InputNode):MarkdownNode[] {
  const start=node.position?.start.offset,end=node.position?.end.offset;
  if(editing&&['definition','footnoteDefinition','footnoteReference'].includes(node.type))return [{type:(node.type==='definition'||node.type==='footnoteDefinition')?'sourceBlock':'sourceInline',source:source.slice(start,end)}];
  if(node.type==='definition')return [];
  const result:MarkdownNode={type:node.type};
  if(editing&&(node.type==='linkReference'||node.type==='imageReference'))result.reference={identifier:node.identifier,label:node.label??undefined,referenceType:node.referenceType};
  if(start!==undefined&&end!==undefined)result.position={start:{offset:start},end:{offset:end}};
  if('value'in node)result.value=node.value;
  if('children'in node)result.children=underlines(['blockquote','listItem'].includes(node.type)?blocks(node.children):node.children.flatMap(normalize));
  // Leading EM SPACEs encode independent item offsets in ordinary Markdown.
  // Older readers retain them as harmless visible spacing, not private tags.
  if(node.type==='listItem'){
   const first=result.children?.[0];
   const text=first?.type==='paragraph'?first.children?.[0]:undefined;
   const match=text?.type==='text'?/^\u2003{1,8}/.exec(text.value??''):null;
   if(match&&text){result.indent=match[0].length;text.value=text.value!.slice(match[0].length);}
  }
  if(node.type==='heading')result.depth=node.depth;
  if(node.type==='list'){result.ordered=node.ordered??false;if(node.start!=null)result.start=node.start;}
  if(node.type==='listItem'&&typeof node.checked==='boolean'){
   result.checked=node.checked;
   if(start!==undefined&&end!==undefined){
    const offset=source.indexOf('[',start)+1;
    if(offset>start&&offset<end&&/^[ xX]\]/.test(source.slice(offset,offset+2)))result.taskOffset=offset;
   }
  }
  if(node.type==='table')result.align=node.align??[];
  if(node.type==='code'){if(node.lang)result.lang=node.lang;if(editing&&node.meta)result.meta=node.meta;}
  if(node.type==='image'||node.type==='imageReference'){
   result.type='image';result.alt=node.alt??'';result.source=source.slice(start,end);
   const definition=node.type==='imageReference'?definitions.get(node.identifier.toUpperCase()):node;
   if(definition){result.url=definition.url;if(definition.title)result.title=definition.title;}
  }
  if(node.type==='link'||node.type==='linkReference'){
   const definition=node.type==='linkReference'?definitions.get(node.identifier.toUpperCase()):node;
   if(!definition||!safeLink(definition.url))return editing?[{type:'sourceInline',source:source.slice(start,end)}]:result.children??[];
   result.type='link';result.url=definition.url;if(definition.title)result.title=definition.title;
  }
  if(node.type==='list'&&result.children?.length){
   const groups:MarkdownNode[]=[];let run:MarkdownNode[]=[];let consumed=0;
   const flush=()=>{if(run.length){groups.push({...result,...(result.ordered?{start:(result.start??1)+consumed}:{}),children:run});consumed+=run.length;run=[];}};
   for(const child of result.children){
    const previous=run.at(-1);
    const count=previous?gap(previous.position?.end.offset,child.position?.start.offset):0;
    if(count){flush();groups.push(...empty(count));}
    run.push(child);
   }
   flush();return groups;
  }
  return [result];
 }
 // CommonMark ignores extra blank lines. Synca retains the empty paragraphs
 // its editor writes (four line endings = one blank paragraph between blocks).
 // Only whitespace gaps between parsed blocks are considered, never code/text.
 const empty=(count:number):MarkdownNode[]=>Array.from({length:count},()=>({type:'paragraph',children:[]}));
 function gap(start:number|undefined,end:number|undefined):number{
  if(start===undefined||end===undefined)return 0;
  const text=source.slice(start,end).replace(/^[ \t]*> ?/gm,'');
  return /^[\s]*$/.test(text)?Math.max(0,Math.floor(((text.match(/\r\n|\n|\r/g)??[]).length-2)/2)):0;
 }
 function blocks(nodes:InputNode[]):MarkdownNode[]{
  const result:MarkdownNode[]=[];
  nodes.forEach((node,index)=>{
   if(index)result.push(...empty(gap(nodes[index-1].position?.end.offset,node.position?.start.offset)));
   result.push(...normalize(node));
  });
  const joined:MarkdownNode[]=[];
  for(const current of result){
   const last=joined.at(-1);
   if(current.type==='list'&&!current.ordered&&last?.type==='list'&&!last.ordered)last.children!.push(...current.children!);
   else joined.push(current);
  }
  return joined;
 }
 function underlines(children:MarkdownNode[]):MarkdownNode[]{
  let opening=-1;
  for(let i=0;i<children.length;i++){
   const child=children[i];
   if(child.type!=='html')continue;
   if(child.value==='<u>'){opening=i;continue;}
   if(child.value==='</u>'&&opening>=0){
    const first=children[opening];const start=first.position?.start.offset,end=child.position?.end.offset;
    if(start!==undefined&&end!==undefined&&!/[\r\n]/.test(source.slice(start,end))){
     children.splice(opening,i-opening+1,{type:'underline',children:children.slice(opening+1,i),position:{start:{offset:start},end:{offset:end}}});i=opening;
    }
   }
   opening=-1;
  }
  return children;
 }
 const children=blocks(tree.children);
 const edge=(text:string)=>/^\s*$/.test(text)?Math.floor((text.match(/\r\n|\n|\r/g)??[]).length/2):0;
 if(tree.children.length){
  children.unshift(...empty(edge(source.slice(0,tree.children[0].position?.start.offset))));
  children.push(...empty(edge(source.slice(tree.children.at(-1)?.position?.end.offset))));
 }else children.push(...empty(edge(source)));

 const plain=children.every(node=>node.type==='paragraph'&&Boolean(node.children?.length)&&node.children?.every(child=>child.type==='text'));
 return {version:1,type:'root',plain,children};
}

/** Validate against the current parsed source, never against a stale or code-like bracket. */
export function toggleMarkdownTask(source:string,offset:number):string|null {
 if(!Number.isInteger(offset)||offset<0)return null;
 const contains=(nodes:MarkdownNode[]):boolean=>nodes.some(node=>node.taskOffset===offset||(node.children!==undefined&&contains(node.children)));
 if(!contains(parseMarkdown(source).children))return null;
 return source.slice(0,offset)+(source[offset]===' '?'x':' ')+source.slice(offset+1);
}
