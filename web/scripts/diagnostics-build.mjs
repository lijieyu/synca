import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Maps are emitted only into the private archive, never into deployable assets.
export function diagnosticsArchive({directory,release,surface}) {
 if(!/^synca@[a-f0-9]{7,40}$/.test(release)||!['web','desktop-renderer'].includes(surface)) throw Error('Invalid diagnostic archive identity');
 return {name:'synca-private-diagnostics', async generateBundle(_options,bundle) {
  const base=path.resolve(directory,release,surface);
  const manifest={release,surface,assets:{}};
  for(const [name,asset] of Object.entries(bundle)) {
   if(!name.endsWith('.map')) continue;
   if(!/^assets\/[\w.-]+\.js\.map$/.test(name)) throw Error('Unexpected diagnostic map path');
   const file=path.join(base,name);
   const map=JSON.parse(String(asset.source));
   if(Array.isArray(map.sources)) map.sources=map.sources.map(source=>String(source).replaceAll('\\','/').replace(/^.*?((?:src|node_modules|scripts)\/)/,'$1'));
   if(Array.isArray(map.sourcesContent)) map.sourcesContent=map.sourcesContent.map((content,index)=>/\.(?:svg|png|jpe?g|webp|gif)(?:\?|$)/.test(map.sources[index]||'')?null:content);
   delete map.sourceRoot;
   const bytes=Buffer.from(JSON.stringify(map));
   await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
   try {await fs.writeFile(file,bytes,{flag:'wx',mode:0o600});}
   catch(error) {if(error.code!=='EEXIST'||!Buffer.from(await fs.readFile(file)).equals(Buffer.from(bytes))) throw error;}
   const chunk=bundle[name.slice(0,-4)];
   if(chunk?.type==='chunk') await fs.writeFile(file.slice(0,-4),chunk.code,{mode:0o600});
   manifest.assets[name]=createHash('sha256').update(bytes).digest('hex');
   delete bundle[name];
  }
  if(!Object.keys(manifest.assets).length) throw Error('Diagnostic build produced no source maps');
  // Each asset is immutable; separate manifests preserve multiple builds of one revision.
  const text=JSON.stringify(manifest,null,2);
  const id=createHash('sha256').update(text).digest('hex').slice(0,16);
  await fs.writeFile(path.join(base,`manifest-${id}.json`),text,{mode:0o600});
 }};
}
