import {Extension} from '@tiptap/core';
import {Plugin} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';

/** View-only hints: formatted empty blocks are not a blank note. */
export const NotePlaceholder=Extension.create<{headingLabel:(level:number)=>string}>({
 name:'notePlaceholder',
 addOptions(){return {headingLabel:level=>`Heading ${level}`};},
 addProseMirrorPlugins(){
  const label=this.options.headingLabel;
  return [new Plugin({props:{
   attributes:({doc})=>({'data-empty':String(doc.childCount===1&&doc.firstChild?.type.name==='paragraph'&&doc.firstChild.content.size===0)}),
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
