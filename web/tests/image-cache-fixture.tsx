import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ProtectedMarkdownImage} from '../src/components/MarkdownImage';
import type {SyncaMessage} from '../src/api/client';
import '../src/i18n';
const host=document.createElement('div');document.body.replaceChildren(host);
const root=createRoot(host);
export function show(scope:string,expiresAt?:string){
 const asset={id:'image',type:'image',imageUrl:'/api/media/large.png',attachmentExpiresAt:expiresAt} as SyncaMessage;
 flushSync(()=>root.render(<ProtectedMarkdownImage key={scope} asset={asset}/>));
 return {images:host.querySelectorAll('img').length,placeholders:host.querySelectorAll('.markdown-image-placeholder').length};
}
