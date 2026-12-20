import { storeVersions } from './storeVersions.js';
import fs from 'node:fs/promises';
import {z} from 'zod';
const version=z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const store=z.object({version,storeURL:z.literal('https://apps.apple.com/app/id6761647007')}).strict();
const packageInfo=z.object({name:z.string(),sha256:z.string().regex(/^[a-f0-9]{64}$/),sha1:z.string().regex(/^[a-f0-9]{40}$/),bytes:z.number().int().positive().max(600*1024*1024)}).strict();
const windows=z.object({version,feed:z.string().url(),url:z.string().url(),sha256:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().positive().max(600*1024*1024),package:packageInfo.optional()}).strict();
const schema=z.object({schema:z.literal(1),ios:store,macos:store,windowsStore:z.object({version,storeURL:z.literal('https://apps.microsoft.com/detail/9PJ7VZ48QM81')}).strict().optional(),windows:z.object({x64:windows.optional(),arm64:windows.optional()}).strict()}).strict();
function published() {
 const {ios,macos,windowsStore}=storeVersions.current;
 return {schema:1,ios:{version:ios,storeURL:store.shape.storeURL.value},macos:{version:macos,storeURL:store.shape.storeURL.value},
  windowsStore:{version:windowsStore,storeURL:'https://apps.microsoft.com/detail/9PJ7VZ48QM81'},windows:{}};
}
export async function appReleases(){
 const catalog=schema.parse(process.env.APP_RELEASES_PATH?JSON.parse(await fs.readFile(process.env.APP_RELEASES_PATH,'utf8')):published());
 for(const arch of ['x64','arm64'] as const){const release=catalog.windows[arch];if(!release)continue;const feed=`https://synca.haerth.cn/downloads/windows/${arch}/`;
  if(release.feed!==feed||release.url!==`${feed}Synca-${release.version}-${arch}-Setup.exe`)throw Error('Invalid release artifact');
  if(release.package && release.package.name!==`Synca-${release.version}-full.nupkg`)throw Error('Invalid release package');}
 return catalog;
}
