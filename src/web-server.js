import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { inspect } from "node:util";
import { Lexer } from "./lexer.js";
import { Parser } from "./parser.js";
import { Interpreter } from "./interpreter.js";

const WEB_DIR=join(dirname(fileURLToPath(import.meta.url)),"..","web");
const MAX_BODY=128*1024;
const MAX_SOURCE=64*1024;
const MIME={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};

function send(res,status,body,type="text/plain; charset=utf-8",extra={}){
  res.writeHead(status,{"Content-Type":type,"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Cache-Control":"no-store",...extra});
  res.end(body);
}
function json(res,status,data){send(res,status,JSON.stringify(data),"application/json; charset=utf-8");}
function loopbackHost(value){
  if(!value)return false;
  try{
    const u=new URL("http://"+value);
    return !u.username&&!u.password&&["127.0.0.1","localhost","[::1]"].includes(u.hostname.toLowerCase());
  }catch{return false;}
}
function sameOrigin(req){
  const host=req.headers.host;
  if(!loopbackHost(host))return false;
  const origin=req.headers.origin;
  if(!origin)return true;
  try{
    const u=new URL(origin);
    return u.protocol==="http:"&&u.host.toLowerCase()===host.toLowerCase()&&loopbackHost(u.host);
  }catch{return false;}
}
async function readJson(req){
  let body="";
  for await(const chunk of req){
    body+=chunk;
    if(Buffer.byteLength(body)>MAX_BODY)throw Object.assign(new Error("Request body is too large."),{status:413});
  }
  try{return JSON.parse(body||"{}");}
  catch{throw Object.assign(new Error("Request body must be valid JSON."),{status:400});}
}
function openBrowser(url){
  let command,args;
  if(process.platform==="win32"){command="cmd";args=["/c","start","",url];}
  else if(process.platform==="darwin"){command="open";args=[url];}
  else{command="xdg-open";args=[url];}
  try{
    const child=spawn(command,args,{detached:true,stdio:"ignore",windowsHide:true});
    child.on("error",()=>{});
    child.unref();
  }catch{}
}

export async function startWebServer(port=4317,options={}){
  const host=options.host??"127.0.0.1";
  if(host!=="127.0.0.1"&&host!=="localhost"&&host!=="::1")throw new Error("ASTRA Web UI can only bind to a loopback address.");
  let running=false;
  const server=createServer(async(req,res)=>{
    if(!sameOrigin(req)){send(res,403,"Local requests only.");return;}
    const url=new URL(req.url??"/","http://localhost");
    if(req.method==="GET"&&["/","/index.html","/app.js","/styles.css"].includes(url.pathname)){
      const name=url.pathname==="/"||url.pathname==="/index.html"?"index.html":url.pathname.slice(1);
      try{
        const body=await readFile(join(WEB_DIR,name));
        const ext=name.slice(name.lastIndexOf("."));
        const headers=name==="index.html"?{"Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}:{};
        send(res,200,body,MIME[ext]??"application/octet-stream",headers);
      }catch{send(res,500,"ASTRA Web UI files could not be read.");}
      return;
    }
    if(req.method==="POST"&&url.pathname==="/api/run"){
      if(req.headers["content-type"]?.split(";")[0].trim()!=="application/json"){json(res,415,{ok:false,error:"Content-Type must be application/json."});return;}
      if(running){json(res,409,{ok:false,error:"ASTRA is already running a program. Please wait."});return;}
      let payload;
      try{payload=await readJson(req);}catch(error){json(res,error.status??400,{ok:false,error:error.message});return;}
      if(typeof payload.source!=="string"){json(res,400,{ok:false,error:"source must be a string."});return;}
      if(Buffer.byteLength(payload.source)>MAX_SOURCE){json(res,413,{ok:false,error:"Source is too large (maximum 64 KB)."});return;}
      running=true;
      const output=[];
      const started=Date.now();
      try{
        const ast=new Parser(new Lexer(payload.source).scan()).parse();
        await new Interpreter(value=>output.push(typeof value==="string"?value:inspect(value,{depth:4,colors:false,compact:true,maxArrayLength:100})),{baseDir:process.cwd()}).run(ast);
        json(res,200,{ok:true,output,durationMs:Date.now()-started});
      }catch(error){
        json(res,422,{ok:false,error:String(error?.message??error),output,durationMs:Date.now()-started});
      }finally{running=false;}
      return;
    }
    send(res,404,"Not found.");
  });
  await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(port,host,()=>{server.off("error",reject);resolve();});
  });
  const address=server.address();
  const url="http://127.0.0.1:"+address.port;
  console.log("ASTRA Web UI is ready / ASTRA Web UIを起動しました");
  console.log("Open / ブラウザで開く: "+url);
  if(options.openBrowser!==false)openBrowser(url);
  return{server,url,close:()=>new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections?.();})};
}
