export interface NavigationState {area:'tasks'|'note'|'library';category:string;libraryCategory:string}
export function restoreNavigation(value:string|null,categories:string[],all:string,legacy=all):NavigationState {
 const valid=(id:unknown)=>typeof id==='string'&&(id===all||categories.includes(id))?id:all;
 let saved:Partial<NavigationState>={};
 try {const parsed=JSON.parse(value??'null');if(parsed&&typeof parsed==='object')saved=parsed;}catch{ /* Fall back to the last supported category. */ }
 return {area:saved.area==='note'||saved.area==='library'?saved.area:'tasks',category:valid(saved.category??legacy),libraryCategory:valid(saved.libraryCategory)};
}
