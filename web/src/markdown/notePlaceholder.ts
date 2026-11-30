import {Extension} from '@tiptap/core';
import {Plugin} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import type {Node} from '@tiptap/pm/model';

export function isBlankNote(doc:Node):boolean {
 // Exiting a list/quote can leave several plain empty paragraphs.
 let blank=doc.childCount>0;
 doc.forEach(node=>{if(node.type.name!=='paragraph'||node.content.size!==0)blank=false;});
 return blank;
}

/** View-only hints: formatted empty blocks are not a blank note. */
export const NotePlaceholder=Extension.create<{headingLabel:(level:number)=>string}>({
 name:'notePlaceholder',
 addOptions(){return {headingLabel:level=>`Heading ${level}`};},
 addProseMirrorPlugins(){
  const label=this.options.headingLabel;
  return [new Plugin({props:{
   attributes:({doc})=>({'data-empty':String(isBlankNote(doc))}),
   decorations:({doc})=>{
    const decorations:Decoration[]=[];
    doc.descendants((node,pos)=>{
     if(node.type.name==='heading'&&node.content.size===0){
      const hint=label(node.attrs.level);
      decorations.push(Decoration.node(pos,pos+node.nodeSize,{'data-heading-placeholder':hint,'aria-label':hint}));
     }
    });
    return DecorationSet.create(doc,decorations);
   },
  }})];
 },
});
