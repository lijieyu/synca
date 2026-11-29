/** Only a server-declared composition can detach a generated image suffix from an unfinished caption. */
export function splitComposedRecord(source:string,ids:readonly string[]|undefined):{caption:string;images:string}|null {
 if(!ids?.length)return null;
 const split=source.lastIndexOf('\n\n');
 const suffix=source.slice(split<0?0:split+2);
 if(!/^!\[\]\(synca-image:[0-9a-f-]{36}\)(?: !\[\]\(synca-image:[0-9a-f-]{36}\))*$/i.test(suffix))return null;
 const allowed=new Set(ids.map(id=>id.toLowerCase()));
 const matches=[...suffix.matchAll(/synca-image:([0-9a-f-]{36})/gi)];
 if(!matches.every(match=>allowed.has(match[1].toLowerCase())))return null;
 return {caption:split<0?'':source.slice(0,split),images:suffix};
}

export function editedRecordBody(caption:string,parts:ReturnType<typeof splitComposedRecord>):string {
 if(!parts)return caption;
 return caption.trim()?caption+'\n\n'+parts.images:parts.images;
}
