import {createRequire} from 'node:module'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
const root=path.resolve(process.env.SYNCA_WEB||'../web')
const modules=path.resolve(process.env.SYNCA_WEB_MODULES||path.join(root,'node_modules'))
const ts=createRequire(path.join(modules,'typescript/package.json'))('./lib/typescript.js')
for (const [source, target] of [['changeNotifications', 'change-notifications'], ['appShortcuts', 'app-shortcuts-policy']]) {
  const core = await fs.readFile(path.join(root, 'src/utils', source + '.ts'), 'utf8')
  await fs.writeFile('app/' + target + '.cjs', ts.transpileModule(core, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText)
}
const diagnosticEnvironment=process.env.VITE_SENTRY_ENVIRONMENT
await fs.writeFile('app/diagnostics-config.json',JSON.stringify(diagnosticEnvironment?{nativeMac:process.platform==='darwin',dsn:process.env.VITE_SENTRY_DSN,environment:diagnosticEnvironment,release:'synca@'+execFileSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8'}).trim()}:null))
const stage=await fs.mkdtemp(path.join(os.tmpdir(),'synca-renderer-'))
try{
  for(const name of ['src','public','scripts','package.json','index.html','vite.config.ts','tsconfig.json','tsconfig.app.json','tsconfig.node.json']){
    await fs.cp(path.join(root,name),path.join(stage,name),{recursive:true})
  }
  await fs.symlink(modules,path.join(stage,'node_modules'),process.platform==='win32'?'junction':'dir')
  execFileSync('git',['apply','--no-index',path.resolve('frontend.patch')],{cwd:stage,stdio:'inherit'})
  await fs.cp('ui',path.join(stage,'src/desktop'),{recursive:true})
  execFileSync(process.execPath,[path.join(modules,'typescript/bin/tsc'),'-b'],{cwd:stage,stdio:'inherit'})
  execFileSync(process.execPath,[path.join(modules,'vite/bin/vite.js'),'build','--outDir',path.resolve('app/renderer'),'--emptyOutDir'],{cwd:stage,stdio:'inherit',env:{...process.env,SYNCA_SOURCE_ROOT:root,SYNCA_DIAGNOSTIC_SURFACE:'desktop-renderer'}})
}finally{await fs.rm(stage,{recursive:true,force:true})}
