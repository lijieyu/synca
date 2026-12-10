import {RecordImageRow} from './RecordImageRow';
import {createElement,Fragment,useMemo,type ReactNode} from 'react';
import {splitComposedRecord} from '../markdown/composedRecord';
import {parseMarkdown,type MarkdownNode} from '../markdown/parse';

interface MarkdownControls {
 onTaskToggle?:(offset:number)=>void;
 taskPending?:boolean;
 composedImageIds?:readonly string[];
 taskLabel?:string;
 /** The host must resolve this UUID against assets owned by the current account. */
 renderOwnedImage?:(node:MarkdownNode)=>ReactNode;
}
const ownedImage=/^synca-image:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const visibleText=(node:MarkdownNode):string=>node.value??node.alt??node.children?.map(visibleText).join('')??'';

/** Records and scratch previews share this renderer and the native parser contract. */
export function MessageMarkdown({text,onTaskToggle,taskPending,taskLabel,renderOwnedImage,composedImageIds}:{text:string}&MarkdownControls){
 const parts=useMemo(()=>splitComposedRecord(text,composedImageIds),[text,composedImageIds]);
 const document=useMemo(()=>{
  if(!parts)return parseMarkdown(text);
  const caption=parseMarkdown(parts.caption),images=parseMarkdown(parts.images);
  return {...caption,plain:false,children:[...caption.children,...images.children]};
 },[text,parts]);
 if(document.plain)return <span className="message-plain">{text}</span>;
 function renderChildren(node:MarkdownNode,listDepth=0):ReactNode{return node.children?.map((child,index)=><Fragment key={index}>{render(child,listDepth)}</Fragment>);}
 function render(node:MarkdownNode,listDepth=0,bullet=false):ReactNode {
  switch(node.type){
   case 'text':case 'html':return node.value;
   case 'paragraph':{
    if(!node.children?.length)return <p aria-hidden="true"><br/></p>;
    if(!node.children?.some(child=>child.type==='image'&&ownedImage.test(child.url??'')))return <p>{renderChildren(node,listDepth)}</p>;
    const groups:{images:boolean;nodes:MarkdownNode[]}[]=[];
    for(const child of node.children){const images=child.type==='image'&&ownedImage.test(child.url??'');const last=groups.at(-1);if(last?.images&&child.type==='text'&&!child.value?.trim())continue;if(last?.images===images)last.nodes.push(child);else groups.push({images,nodes:[child]});}
    return <>{groups.map((group,index)=>group.images?<RecordImageRow key={index}>{group.nodes.map((child,i)=><span key={i}>{render(child)}</span>)}</RecordImageRow>:<p key={index}>{group.nodes.map((child,i)=><Fragment key={i}>{render(child)}</Fragment>)}</p>)}</>;
   }
   case 'heading':return createElement(`h${node.depth??1}`,null,renderChildren(node,listDepth));
   case 'strong':return <strong>{renderChildren(node,listDepth)}</strong>;
   case 'emphasis':return <em>{renderChildren(node,listDepth)}</em>;
   case 'delete':return <del>{renderChildren(node,listDepth)}</del>;
   case 'underline':return <u>{renderChildren(node,listDepth)}</u>;
   case 'inlineCode':return <code>{node.value}</code>;
   case 'code':return <pre tabIndex={0}><code className={node.lang?`language-${node.lang}`:undefined}>{node.value+'\n'}</code></pre>;
   case 'break':return <br/>;
   case 'thematicBreak':return <hr/>;
   case 'blockquote':return <blockquote>{renderChildren(node,listDepth)}</blockquote>;
   case 'list':return node.ordered?<ol start={node.start}>{node.children?.map((child,index)=><Fragment key={index}>{render(child,listDepth)}</Fragment>)}</ol>:<ul>{node.children?.map((child,index)=><Fragment key={index}>{render(child,listDepth,true)}</Fragment>)}</ul>;
   case 'listItem':{
    const task=typeof node.checked==='boolean';const offset=node.taskOffset;
    const label=node.children?.filter(child=>child.type!=='list').map(visibleText).join(' ').trim();
    const effective=listDepth+(node.indent??0);
    return <li style={{marginInlineStart:node.indent?`${node.indent*1.35}em`:undefined,listStyleType:bullet&&!task?(effective===0?'disc':effective===1?'circle':'square'):undefined}} className={task?'task-list-item':undefined}>{task&&<><input type="checkbox" checked={node.checked} disabled={!onTaskToggle||offset===undefined}
     aria-label={label||taskLabel} aria-disabled={taskPending||undefined}
     onChange={()=>{if(!taskPending&&offset!==undefined)onTaskToggle?.(offset);}}/>{' '}</>}{node.children?.map((child,index)=><Fragment key={index}>{index===0&&child.type==='paragraph'?<span className="message-list-text" style={{whiteSpace:'pre-wrap'}}>{renderChildren(child)}</span>:render(child,effective+1)}</Fragment>)}</li>;
   }
   case 'table':return <div className="message-table-scroll" tabIndex={0}><table>{node.children?.map((row,index)=>{
    const cells=<tr>{row.children?.map((cell,column)=>createElement(index===0?'th':'td',{key:column,style:{textAlign:node.align?.[column]??undefined},scope:index===0?'col':undefined},<div className="message-table-cell">{renderChildren(cell)}</div>))}</tr>;
    return index===0?<thead key={index}>{cells}</thead>:<tbody key={index}>{cells}</tbody>;
   })}</table></div>;
   case 'link':return <a href={node.url} title={node.title} className="message-link" target="_blank" rel="noopener noreferrer">{renderChildren(node,listDepth)}</a>;
   case 'image':return (node.url&&ownedImage.test(node.url)?renderOwnedImage?.(node):undefined)??node.source??node.alt;
   default:return renderChildren(node,listDepth)??node.value;
  }
 }
 const captionCount=parts?parseMarkdown(parts.caption).children.length:0;
 return <div className="message-markdown">{parts ? <>
  {parts.caption.trim() && <div className="record-caption">{document.children.slice(0,captionCount).map((node,index)=><Fragment key={index}>{render(node)}</Fragment>)}</div>}
  {document.children.slice(captionCount).map((node,index)=><Fragment key={index}>{render(node)}</Fragment>)}
 </> : document.children.map((node,index)=><Fragment key={index}>{render(node)}</Fragment>)}</div>;
}
