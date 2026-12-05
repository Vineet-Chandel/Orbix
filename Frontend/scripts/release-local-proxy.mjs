// Disposable HTTPS edge fixture; never use as production reverse proxy.
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
const [cert,key] = process.argv.slice(2);
const publicHost='orbix-public.test:8443', adminHost='orbix-admin.test:8443';
https.createServer({cert:fs.readFileSync(cert),key:fs.readFileSync(key)},(req,res)=>{
    const host=req.headers.host;
    const pathname=new URL(req.url,'https://fixture.invalid').pathname;
    const adminPath=/^\/(?:admin|api\/admin)(?:\/|$)/.test(pathname);
    const assets=/^\/(?:assets\/|fonts\/|logos\/|orbix-|favicon|icon-|apple-touch-icon)/.test(pathname);
    if(host!==publicHost&&host!==adminHost){res.writeHead(421);res.end();return;}
    if((host===publicHost&&adminPath)||(host===adminHost&&!adminPath&&!assets)){res.writeHead(404);res.end();return;}
    const upstream=http.request({host:'127.0.0.1',port:3000,path:req.url,method:req.method,headers:{...req.headers,host,'x-forwarded-proto':'https','x-forwarded-host':host,'x-forwarded-for':'127.0.0.1'}},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
    upstream.on('error',()=>{res.writeHead(502);res.end();}); req.pipe(upstream);
}).listen(8443,'127.0.0.1',()=>console.log('Isolated HTTPS edge listening on 127.0.0.1:8443'));
