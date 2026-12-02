import type {EditorNode} from '../markdown/editorDocument';

export interface TextStatistics {
 words:number;
 charactersWithoutSpaces:number;
 charactersWithSpaces:number;
}

// Fixed segmentation locale: changing UI language must not change a document's count.
// Runtime Unicode/ICU upgrades must pass the shared corpus before release.
const wordSegments=new Intl.Segmenter('en',{granularity:'word'});
const graphemes=new Intl.Segmenter('en',{granularity:'grapheme'});
const han=/\p{Script=Han}/u;
const pictograph=/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const whitespace=/\p{White_Space}/u;
const structuralWhitespace=/[\r\n\t\v\f\u0085\u2028\u2029]/u;

/** Synca policy v1. Input is visible editor text, never serialized Markdown.
 * Characters are Unicode code points (not UTF-16 units or graphemes), without normalization.
 * Words are Han characters + complete pictographic graphemes + Unicode word-like segments.
 * This deliberately does not claim compatibility with Joyspace's unknown word algorithm.
 */
export function countTextStatistics(text:string):TextStatistics {
 let charactersWithoutSpaces=0,charactersWithSpaces=0,words=0;
 for(const point of text){
  if(!structuralWhitespace.test(point))charactersWithSpaces++;
  if(!whitespace.test(point))charactersWithoutSpaces++;
 }
 const prose:string[]=[];
 for(const {segment} of graphemes.segment(text)){
  const hanPoints=Array.from(segment).filter(point=>han.test(point)).length;
  if(hanPoints){words+=hanPoints;prose.push(' ');}
  else if(pictograph.test(segment)){words++;prose.push(' ');}
  else prose.push(segment);
 }
 for(const item of wordSegments.segment(prose.join('')))if(item.isWordLike)words++;
 return {words,charactersWithoutSpaces,charactersWithSpaces};
}

/** Marks and URLs are metadata; block/cell boundaries separate words without adding spaces.
 * raw nodes are intentionally displayed literally by the editor, so their visible source counts.
 * Accepts a complete editor document or a selection fragment wrapped in a doc node.
 */
export function editorStatisticsText(node:EditorNode):string {
 switch(node.type){
  case 'text':return node.text??'';
  case 'hardBreak':return '\n';
  case 'ownedImage':case 'imageRow':case 'horizontalRule':return '';
  case 'rawInline':case 'rawBlock':return typeof node.attrs?.source==='string'?node.attrs.source:'';
 }
 const separator=['paragraph','heading','codeBlock'].includes(node.type)?'':'\n';
 return (node.content??[]).map(editorStatisticsText).join(separator);
}
