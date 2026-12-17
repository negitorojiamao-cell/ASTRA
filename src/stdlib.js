import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, resolve, relative, isAbsolute, sep } from "node:path";

function within(root,path){
  const rel=relative(resolve(root),resolve(path));
  return rel===""||(!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel));
}

export function resolveProjectFile(projectDir,baseDir,requested,requireExisting=false){
  if(typeof requested!=="string"||!requested.length)throw new Error("fs path must be a non-empty string");
  const root=realpathSync(projectDir),base=realpathSync(baseDir),absolute=resolve(base,requested);
  if(!within(root,absolute))throw new Error("Filesystem access must stay inside the ASTRA project directory");
  if(existsSync(absolute)){
    const info=lstatSync(absolute);
    if(info.isSymbolicLink())throw new Error("Filesystem access through symbolic links is not allowed");
    const real=realpathSync(absolute);
    if(!within(root,real))throw new Error("Filesystem path resolves outside the ASTRA project directory");
    return real;
  }
  if(requireExisting)throw new Error("File or directory does not exist: "+requested);
  let ancestor=dirname(absolute);
  while(!existsSync(ancestor)){
    const parent=dirname(ancestor);
    if(parent===ancestor)throw new Error("Cannot find an existing parent directory for: "+requested);
    ancestor=parent;
  }
  const realAncestor=realpathSync(ancestor);
  if(!within(root,realAncestor))throw new Error("Filesystem path resolves outside the ASTRA project directory");
  return absolute;
}

export function parseCSV(input,delimiter=","){
  if(typeof input!=="string")throw new Error("csv.parse expects a string");
  if(typeof delimiter!=="string"||delimiter.length!==1||delimiter==='"'||delimiter==="\r"||delimiter==="\n")throw new Error("CSV delimiter must be one non-quote character");
  if(input==="")return [];
  const rows=[];let row=[],field="",quoted=false,closedQuote=false;
  for(let i=0;i<input.length;i++){
    const ch=input[i];
    if(quoted){
      if(ch==='"'){
        if(input[i+1]==='"'){field+='"';i++;}
        else{quoted=false;closedQuote=true;}
      }else field+=ch;
      continue;
    }
    if(ch===delimiter){row.push(field);field="";closedQuote=false;continue;}
    if(ch==="\r"||ch==="\n"){
      row.push(field);rows.push(row);row=[];field="";closedQuote=false;
      if(ch==="\r"&&input[i+1]==="\n")i++;
      continue;
    }
    if(ch==='"'){
      if(field.length||closedQuote)throw new Error("CSV quote must begin a field");
      quoted=true;continue;
    }
    if(closedQuote)throw new Error("Unexpected text after a closing CSV quote");
    field+=ch;
  }
  if(quoted)throw new Error("Unterminated quoted CSV field");
  if(field.length||row.length||!/(?:\r|\n)$/.test(input)){row.push(field);rows.push(row);}
  return rows;
}

export function stringifyCSV(rows,delimiter=","){
  if(!Array.isArray(rows))throw new Error("csv.stringify expects an array of rows");
  if(typeof delimiter!=="string"||delimiter.length!==1||delimiter==='"'||delimiter==="\r"||delimiter==="\n")throw new Error("CSV delimiter must be one non-quote character");
  return rows.map((row,index)=>{
    if(!Array.isArray(row))throw new Error("CSV row "+index+" must be an array");
    return row.map(value=>{
      const text=value===null||value===undefined?"":String(value);
      return /["\r\n]/.test(text)||text.includes(delimiter)||/^\s|\s$/.test(text)
        ?'"'+text.replaceAll('"','""')+'"':text;
    }).join(delimiter);
  }).join("\r\n");
}

export async function httpRequest(url,method,body=null,contentType="text/plain",timeoutMs=10000){
  if(typeof url!=="string")throw new Error("http URL must be a string");
  let parsed;
  try{parsed=new URL(url);}catch{throw new Error("Invalid HTTP URL");}
  if(!["http:","https:"].includes(parsed.protocol))throw new Error("Only http and https URLs are supported");
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw new Error("HTTP timeout must be an integer from 1 to 30000 ms");
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const headers=method==="POST"?{"content-type":String(contentType)}:undefined;
    const response=await fetch(parsed,{method,body:method==="POST"?String(body??""):undefined,headers,signal:controller.signal});
    const text=await response.text(),responseHeaders=new Map();
    for(const [name,value] of response.headers.entries())responseHeaders.set(name,value);
    return new Map([["status",response.status],["ok",response.ok],["body",text],["headers",responseHeaders]]);
  }catch(error){
    if(error?.name==="AbortError")throw new Error("HTTP request timed out after "+timeoutMs+" ms");
    throw new Error("HTTP request failed: "+String(error?.message??error));
  }finally{clearTimeout(timer);}
}
