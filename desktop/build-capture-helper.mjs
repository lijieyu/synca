import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import headers from 'node-api-headers';
export async function buildCaptureHelper(resources){
 if(process.platform!=='darwin')throw Error('The macOS capture helper requires Xcode on macOS.');
 const destination=path.join(resources,'native');await fs.mkdir(destination,{recursive:true});
 const target=path.join(destination,'synca-window-bounds');
 execFileSync('xcrun',['clang','-fobjc-arc','-O2','-arch','arm64','-arch','x86_64','-mmacosx-version-min=13.0','-framework','Foundation','-framework','CoreGraphics',fileURLToPath(new URL('./native/window-bounds.m',import.meta.url)),'-o',target],{stdio:'inherit'});
 await buildCaptureWindow(resources);
 await buildScreenCapture(resources);
 await buildScrollInput(resources);
 return target;
}
export async function buildCaptureWindow(resources){
 if(process.platform!=='darwin')throw Error('The capture window bridge requires macOS.');
 const destination=path.join(resources,'native');await fs.mkdir(destination,{recursive:true});
 const target=path.join(destination,'synca-capture-window.node');
 execFileSync('xcrun',['clang','-fobjc-arc','-O2','-bundle','-undefined','dynamic_lookup','-arch','arm64','-arch','x86_64','-mmacosx-version-min=13.0','-DNAPI_VERSION=8','-I',headers.include_dir,'-framework','AppKit',fileURLToPath(new URL('./native/capture-window.m',import.meta.url)),'-o',target],{stdio:'inherit'});
 return target;
}
export async function buildWindowsCaptureHelper(resources,arch){
 if(process.platform!=='win32')throw Error('Build Windows packages on the Windows Runner to include the native capture helper.');
 const destination=path.resolve(resources,'native');
 execFileSync('pwsh.exe',['-NoProfile','-File',fileURLToPath(new URL('./build-windows-capture-helper.ps1',import.meta.url)),'-Arch',arch,'-OutputDirectory',destination],{stdio:'inherit'});
 await fs.access(path.join(destination,'synca-window-bounds.exe'));
}
export async function buildScreenCapture(resources){
 if(process.platform!=='darwin')throw Error('The screen capture bridge requires macOS.');
 const destination=path.join(resources,'native');await fs.mkdir(destination,{recursive:true});
 const target=path.join(destination,'synca-screen-capture.node');
 execFileSync('xcrun',['clang','-fobjc-arc','-O2','-bundle','-undefined','dynamic_lookup','-arch','arm64','-arch','x86_64','-mmacosx-version-min=13.0','-DNAPI_VERSION=8','-I',headers.include_dir,'-framework','Foundation','-framework','CoreGraphics','-framework','ScreenCaptureKit','-framework','ImageIO',fileURLToPath(new URL('./native/screen-capture.m',import.meta.url)),'-o',target],{stdio:'inherit'});
 return target;
}

export async function buildScrollInput(resources){
 const destination=path.join(resources,'native');await fs.mkdir(destination,{recursive:true});
 const target=path.join(destination,'synca-scroll-input');
 execFileSync('xcrun',['clang','-fobjc-arc','-O2','-arch','arm64','-arch','x86_64','-mmacosx-version-min=13.0','-framework','AppKit','-framework','CoreGraphics',fileURLToPath(new URL('./native/scroll-input.m',import.meta.url)),'-o',target],{stdio:'inherit'});
 return target;
}
