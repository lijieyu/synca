import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import headers from 'node-api-headers';

const sdkVersion='9.36.0';
const sdkSHA='a449c2594ae1cd89a607e126029543237dc074621c305ae82a4d0f53567c4628';
export async function buildNativeDiagnostics(resources,{archive=process.env.SYNCA_SENTRY_COCOA_ARCHIVE,test=false}={}){
 if(process.platform!=='darwin')throw Error('Native Mac diagnostics requires Xcode');
 const stage=await fs.mkdtemp(path.join(os.tmpdir(),'synca-native-diagnostics-'));
 try {
  const zip=archive||path.join(stage,'Sentry.zip');
  if(!archive)execFileSync('/usr/bin/curl',['-fsSL','--proto','=https','--max-time','240','--retry','2',`https://github.com/getsentry/sentry-cocoa/releases/download/${sdkVersion}/Sentry.xcframework.zip`,'-o',zip],{stdio:'inherit'});
  if(createHash('sha256').update(await fs.readFile(zip)).digest('hex')!==sdkSHA)throw Error('Sentry Cocoa checksum mismatch');
  execFileSync('/usr/bin/ditto',['-x','-k',zip,stage]);
  const frameworks=path.join(stage,'Sentry.xcframework/macos-arm64_arm64e_x86_64');
  const native=path.join(resources,'native');await fs.mkdir(native,{recursive:true});
  const target=path.join(native,'synca-native-diagnostics.node');
  const clang=execFileSync('xcrun',['--find','clang'],{encoding:'utf8'}).trim();
  const swiftLibraries=path.resolve(path.dirname(clang),'../lib/swift/macosx');
  const source=name=>fileURLToPath(new URL('./native/'+name,import.meta.url));
  const slices=[];
  for(const arch of ['arm64','x86_64']){
   const objects=[];
   for(const filename of ['diagnostics.m','diagnostics-sanitize.m']){
    const object=path.join(stage,arch+'-'+filename+'.o');objects.push(object);
    execFileSync('xcrun',['clang','-c','-fobjc-arc','-g','-O1','-arch',arch,'-mmacosx-version-min=13.0','-DNAPI_VERSION=8',...(test?['-DSYNCA_DIAGNOSTICS_TEST=1']:[]),'-I',headers.include_dir,'-F',frameworks,source(filename),'-o',object],{stdio:'inherit'});
   }
   const slice=path.join(stage,arch+'.node');slices.push(slice);
   execFileSync('xcrun',['clang','-bundle','-undefined','dynamic_lookup','-arch',arch,'-mmacosx-version-min=13.0','-F',frameworks,'-framework','Sentry','-framework','Foundation','-framework','AppKit','-framework','Security','-framework','SystemConfiguration','-lc++','-lz','-L',swiftLibraries,'-L','/usr/lib/swift','-Wl,-rpath,/usr/lib/swift',...objects,'-o',slice],{stdio:'inherit'});
  }
  execFileSync('xcrun',['lipo','-create',...slices,'-output',target]);
  const symbols=path.join(process.env.SYNCA_DIAGNOSTICS_ARCHIVE||path.resolve(resources,'../../..'),'native-symbols');await fs.mkdir(symbols,{recursive:true});
  execFileSync('xcrun',['dsymutil',target,'-o',path.join(symbols,'synca-native-diagnostics.node.dSYM')],{stdio:'inherit'});
  // Static SDK resource bundle: keep its required privacy manifest in the shipped app.
  const bundle=path.join(resources,'Sentry.bundle');await fs.mkdir(bundle,{recursive:true});
  await fs.copyFile(path.join(frameworks,'Sentry.framework/Resources/PrivacyInfo.xcprivacy'),path.join(bundle,'PrivacyInfo.xcprivacy'));
  await fs.writeFile(path.join(bundle,'Info.plist'),'<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>io.sentry.resource</string><key>CFBundlePackageType</key><string>BNDL</string></dict></plist>');
  return {target,symbols};
 }finally{await fs.rm(stage,{recursive:true,force:true});}
}
