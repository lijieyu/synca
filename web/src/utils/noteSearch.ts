import {searchMatchRanges} from './messageSearch.ts';
export interface MatchRange {from:number;to:number}
/** Preserve individual occurrences, sharing normalization and pinyin semantics with global search. */
export function findTextRanges(text:string,query:string):MatchRange[] {
 return searchMatchRanges(text,query,false).map(range=>({from:range.start,to:range.end}));
}
