import type {Transaction} from '@tiptap/pm/state';
import type {EditorView} from '@tiptap/pm/view';
import {closeHistory} from '@tiptap/pm/history';

export function removeEditorImage(view:EditorView,position:number|undefined){
 if(position===undefined||!view.editable)return;
 const tr=deleteOwnedImage(closeHistory(view.state.tr),position);
 if(tr){view.dispatch(tr);view.dispatch(closeHistory(view.state.tr));view.focus();}
}

/** Delete one image in one history step; empty table cells retain their required paragraph. */
export function deleteOwnedImage(tr:Transaction,position:number):Transaction|null {
 if(position<0||position>=tr.doc.content.size)return null;
 const image=tr.doc.nodeAt(position),at=tr.doc.resolve(position);
 if(image?.type.name!=='ownedImage'||at.parent.type.name!=='imageRow')return null;
 if(at.parent.childCount>1)return tr.delete(position,position+image.nodeSize);
 const rowStart=at.before(),parent=at.node(at.depth-1);
 if(parent.type.name==='tableCell'||parent.type.name==='tableHeader')return tr.replaceWith(rowStart,rowStart+at.parent.nodeSize,tr.doc.type.schema.nodes.paragraph.create());
 return tr.delete(rowStart,rowStart+at.parent.nodeSize);
}
