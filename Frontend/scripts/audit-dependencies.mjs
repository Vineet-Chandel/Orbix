// Read-only dependency inventory and production bundle attribution. No installs or source edits.
import { readFileSync, readdirSync, statSync, lstatSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { build } from 'vite';
const frontend = fileURLToPath(new URL('../', import.meta.url));
const root = resolve(frontend, '..');
const out = resolve(process.argv[2] || resolve(root, 'docs/performance/frontend-dependency-audit'));
mkdirSync(out, { recursive: true });
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const manifest = read(resolve(frontend, 'package.json'));
const lock = read(resolve(frontend, 'package-lock.json'));
const ssrLock = read(resolve(root, 'WebRuntime/frontend/package-lock.json'));
const direct = { ...manifest.dependencies, ...manifest.devDependencies };
const nameFor = p => p.split('node_modules/').at(-1);
const rootFor = n => n.startsWith('@') ? n.split('/').slice(0,2).join('/') : n.split('/')[0];
const write = (n,v) => writeFileSync(resolve(out,n), JSON.stringify(v,null,2)+'\n');
const csv = (n,rows) => writeFileSync(resolve(out,n),rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n');
function walk(dir, fn) { for(const e of readdirSync(dir,{withFileTypes:true})) { if(e.name==='node_modules'||e.name==='.git'||e.name==='dist'||e.name==='dist-server') continue; const p=resolve(dir,e.name); if(e.isDirectory()) walk(p,fn); else if(e.isFile()) fn(p); } }
const usages = {};
const sourceRoots = [resolve(frontend,'src'),resolve(frontend,'scripts'),resolve(root,'shared')];
function scan(file) {
 if(file.endsWith('.css')) {
    for(const m of readFileSync(file,'utf8').matchAll(/@import\s+["']([^"']+)["']/g)) {
        if(!m[1].startsWith('.')&&!m[1].startsWith('/'))(usages[rootFor(m[1])]??=[]).push({file:relative(root,file),kind:'css',specifier:m[1]});
    }
    return;
 }
 if(!/\.[cm]?[jt]sx?$/.test(file))return;
 const src=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
 function add(value,kind) { if(!value||value.startsWith('.')||value.startsWith('/')||value.startsWith('node:'))return; const name=rootFor(value); (usages[name]??=[]).push({file:relative(root,file),kind,specifier:value}); }
 function visit(n) {
 if(ts.isImportDeclaration(n))add(n.moduleSpecifier.text,n.importClause?.isTypeOnly?'type':'static');
 else if(ts.isExportDeclaration(n)&&n.moduleSpecifier)add(n.moduleSpecifier.text,n.isTypeOnly?'type':'export');
 else if(ts.isCallExpression(n)&&n.arguments[0]&&ts.isStringLiteralLike(n.arguments[0])&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||(ts.isIdentifier(n.expression)&&n.expression.text==='require')))add(n.arguments[0].text,n.expression.kind===ts.SyntaxKind.ImportKeyword?'dynamic':'require');
 ts.forEachChild(n,visit);
 } visit(src);
}
for(const dir of sourceRoots)walk(dir,scan);
for(const e of readdirSync(frontend,{withFileTypes:true}))if(e.isFile())scan(resolve(frontend,e.name));
const reuse = process.argv.includes('--reuse-bundle');
const bundle = reuse ? read(resolve(out,'client-chunks.json')) : [];
const previous = process.cwd();
process.chdir(frontend);
if (!reuse) await build({mode:'production',build:{write:false},plugins:[{name:'orbix-dependency-audit',generateBundle(_options,generated){
 for(const [file,item] of Object.entries(generated))if(item.type==='chunk'){
 const packages={};let appBytes=0;
 for(const [id,m] of Object.entries(item.modules)){
 const normalized=id.replaceAll('\\','/'); const idx=normalized.lastIndexOf('/node_modules/');const size=m.renderedLength??0;
 if(idx>=0){const pkg=rootFor(normalized.slice(idx+14)); packages[pkg]=(packages[pkg]??0)+size;}else appBytes+=size;
 }
 bundle.push({file,rawBytes:Buffer.byteLength(item.code),gzipBytes:gzipSync(item.code).length,brotliBytes:brotliCompressSync(item.code).length,entry:item.isEntry,dynamicEntry:item.isDynamicEntry,imports:item.imports,dynamicImports:item.dynamicImports,appRenderedBytes:appBytes,packageRenderedBytes:packages});
 }
}}]});
process.chdir(previous);
// Vite's final post-render transforms can change bytes after the audit plugin.
// Use final files from the matching production dist for transfer measurements.
for (const chunk of bundle) {
    const finalPath=resolve(frontend,'dist',chunk.file);
    if (!existsSync(finalPath)) throw new Error('Refresh production dist before auditing: '+chunk.file);
    const bytes=readFileSync(finalPath);
    const gzip=gzipSync(bytes).length;
    if (bytes.length!==chunk.rawBytes || gzip!==chunk.gzipBytes) chunk.brotliBytes=brotliCompressSync(bytes).length;
    chunk.rawBytes=bytes.length;
    chunk.gzipBytes=gzip;
}
const routeReport=JSON.parse(execFileSync(process.execPath,[resolve(frontend,'scripts/performance-bundle-report.mjs'),resolve(frontend,'dist'),'--graph'],{encoding:'utf8',maxBuffer:16*1024*1024}));
write('route-bundle-graph.json',routeReport);
write('client-chunks.json',bundle);
const routeAttribution=[['route','package','rendered module bytes (before final minification)','chunks']];
for (const [route, data] of Object.entries(routeReport.routes)) {
    const contributions=new Map();
    for (const chunk of bundle) if (data.js.files.includes(chunk.file)) {
        for (const [name, size] of Object.entries(chunk.packageRenderedBytes)) {
            const value=contributions.get(name)??[0,0];
            value[0]+=size; value[1]++; contributions.set(name,value);
        }
    }
    for (const [name, value] of [...contributions].sort((a,b)=>b[1][0]-a[1][0])) routeAttribution.push([route,name,...value]);
}
csv('route-package-attribution.csv',routeAttribution);
const ssrImports={};
walk(resolve(frontend,'dist-server'),f=>{if(!f.endsWith('.js'))return;const src=ts.createSourceFile(f,readFileSync(f,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);function visit(n){let v;if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n))v=n.moduleSpecifier?.text;else if(ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword&&ts.isStringLiteralLike(n.arguments[0]))v=n.arguments[0].text;if(v&&!v.startsWith('.')&&!v.startsWith('node:'))(ssrImports[rootFor(v)]??=new Set()).add(relative(frontend,f));ts.forEachChild(n,visit);}visit(src);});
write('source-imports.json',usages);
const packages=lock.packages;
const edges=[];
function resolveDependency(from,name){let p=from;while(true){const key=(p?p+'/':'')+'node_modules/'+name;if(packages[key])return key;const i=p.lastIndexOf('/node_modules/');if(i<0){if(p==='')return null;p='';}else p=p.slice(0,i);}}
for(const [p,m] of Object.entries(packages)){for(const [kind,ds] of [['required',m.dependencies],['optional',m.optionalDependencies],['peer',m.peerDependencies]])for(const [dep,range] of Object.entries(ds??{})){const target=resolveDependency(p,dep);edges.push({from:p||'(root)',kind,name:dep,range,target});}}
write('dependency-edges.json',edges);
const edgeMap=new Map();for(const e of edges)if(e.target){const list=edgeMap.get(e.from)??[];list.push(e.target);edgeMap.set(e.from,list);}
function closure(p){const seen=new Set();function visit(k){if(seen.has(k))return;seen.add(k);for(const v of edgeMap.get(k)??[])visit(v);}visit(p);return seen;}
function ownSize(dir){let logical=0,allocated=0,files=0; if(!existsSync(dir))return null;function visit(d){for(const e of readdirSync(d,{withFileTypes:true})){if(e.name==='node_modules')continue;const f=resolve(d,e.name);if(e.isDirectory())visit(f);else if(e.isFile()){const s=lstatSync(f);logical+=s.size;allocated+=s.blocks*512;files++;}}}visit(dir);return{logical,allocated,files};}
const inventory=[];
for(const [p,m] of Object.entries(packages)){if(!p)continue;const name=nameFor(p);const local=ownSize(resolve(frontend,p));const runtime=ssrLock.packages[p];inventory.push({path:p,name,version:m.version,scope:direct[name]&&p==='node_modules/'+name?(manifest.dependencies[name]?'direct-production':'direct-development'):(m.dev?'transitive-development':'transitive-production'),license:m.license??'',lockDev:!!m.dev,optional:!!m.optional,os:m.os??[],cpu:m.cpu??[],nodeEngine:m.engines?.node??'',hasInstallScript:!!m.hasInstallScript,integrity:!!m.integrity,installed:!!local,ownLogicalBytes:local?.logical??0,ownAllocatedBytes:local?.allocated??0,fileCount:local?.files??0,ssrLockSamePath:runtime?.version===m.version,requiredDependencies:m.dependencies??{},optionalDependencies:m.optionalDependencies??{},peerDependencies:m.peerDependencies??{}});}
write('all-packages.json',inventory);
csv('all-packages.csv',[['path','package','version','scope','license','optional','os','cpu','node engine','install script','integrity','installed','own logical bytes','own allocated bytes','file count','SSR lock same path/version'],...inventory.map(x=>[x.path,x.name,x.version,x.scope,x.license,x.optional,x.os.join('|'),x.cpu.join('|'),x.nodeEngine,x.hasInstallScript,x.integrity,x.installed,x.ownLogicalBytes,x.ownAllocatedBytes,x.fileCount,x.ssrLockSamePath])]);
const index=new Map(inventory.map(x=>[x.path,x]));
const contributions={};for(const chunk of bundle)for(const [name,n] of Object.entries(chunk.packageRenderedBytes))contributions[name]=(contributions[name]??0)+n;
const rootRows=Object.entries(direct).map(([name,range])=>{const p='node_modules/'+name;const i=index.get(p);const c=closure(p);const u=usages[name]??[];return {name,declaredRange:range,version:i?.version,scope:manifest.dependencies[name]?'production':'development',license:i?.license,sourceFiles:[...new Set(u.filter(x=>!x.file.includes('.test.')).map(x=>x.file))],testFiles:[...new Set(u.filter(x=>x.file.includes('.test.')).map(x=>x.file))],dynamicImports:u.filter(x=>x.kind==='dynamic').length,ownAllocatedBytes:i?.ownAllocatedBytes??0,closurePackageCount:c.size,closureAllocatedBytes:[...c].reduce((v,k)=>v+(index.get(k)?.ownAllocatedBytes??0),0),clientRenderedBytes:contributions[name]??0,clientChunks:bundle.filter(x=>Object.hasOwn(x.packageRenderedBytes,name)).map(x=>x.file),ssrExternalChunks:[...(ssrImports[name]??[])],ssrDirect:!!ssrLock.packages[''].dependencies[name]};});
write('direct-packages.json',rootRows);
csv('direct-packages.csv',[['package','range','version','scope','license','source files','test files','dynamic imports','own allocated bytes','closure package count','closure allocated bytes (overlaps other roots)','client rendered bytes','SSR external chunks','SSR direct'],...rootRows.map(x=>[x.name,x.declaredRange,x.version,x.scope,x.license,x.sourceFiles.length,x.testFiles.length,x.dynamicImports,x.ownAllocatedBytes,x.closurePackageCount,x.closureAllocatedBytes,x.clientRenderedBytes,x.ssrExternalChunks.length,x.ssrDirect])]);
write('client-package-attribution.json',Object.entries(contributions).sort((a,b)=>b[1]-a[1]).map(([name,renderedBytes])=>({name,renderedBytes,chunks:bundle.filter(c=>Object.hasOwn(c.packageRenderedBytes,name)).map(c=>c.file)})));
console.log('Audited',inventory.length,'lock entries,',rootRows.length,'direct packages,',bundle.length,'client chunks.');
