type Rect={top:number;bottom:number;left:number;right:number};
/** Move only the overlay when the scroll boundary leaves the current match covered. */
export function searchOverlayTop(match:Rect,overlay:Rect,viewport:{top:number;bottom:number}):number|null {
 const gap=8,height=overlay.bottom-overlay.top;
 if(match.right<=overlay.left||match.left>=overlay.right||match.bottom<=overlay.top-gap||match.top>=overlay.bottom+gap)return null;
 const below=match.bottom+gap;
 if(below+height<=viewport.bottom-gap)return below-viewport.top;
 const above=match.top-height-gap;
 if(above>=viewport.top+gap)return above-viewport.top;
 return null;
}
