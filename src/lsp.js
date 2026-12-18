import { Lexer } from "./lexer.js";
import { Parser } from "./parser.js";
import { TypeChecker } from "./typechecker.js";
import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const KEYWORDS=[
  "value","const","speak","if","then","else","end","while","do","true","false",
  "null","and","or","not","fn","return","import","as","export","type","class",
  "for","in","try","catch","finally","throw","break","continue","extends","super",
  "async","await","map","new"
];
const TYPES=["number","string","boolean","null","array","array<T>","map<K, V>","function","task<T>","any"];
const MODULES=["std/math","std/text","std/array","std/random","std/sequence","std/json","std/async","std/test","std/fs","std/path","std/time","std/http","std/csv"];
const BUILTINS=["abs","floor","ceil","round","sqrt","sin","cos","tan","log","exp","min","max","pow","length","upper","lower","trim","contains","split","join","push","pop","sort","reverse","range","random","integer","randint","uniform","randrange","choice","choices","shuffle","sample","seed","sleep","resolve","assert","equal","notEqual","deepEqual","fail"];
const RANDOM_MODULE_MEMBERS=["random","integer","randint","uniform","randrange","choice","choices","shuffle","sample","seed"];
const WORD_DOCS={
  value:"Declares a mutable variable. Example: value count: number := 1.",
  const:"Declares an immutable binding.",
  fn:"Declares a function. Generic parameters use fn identity<T>(item: T): T.",
  return:"Returns a value from the current function.",
  async:"Declares an asynchronous function.",
  await:"Waits for an asynchronous task and produces its result.",
  type:"Declares a type alias.",
  class:"Declares a class.",
  if:"Starts a conditional block. ASTRA uses if condition then ... else ... end."
};
const DECLARATIONS=new Set(["Declare","Function","Class","TypeAlias","Import"]);
const KIND={Declare:13,Function:12,Class:5,TypeAlias:25,Import:2};
const MAX_HEADER_BYTES=16*1024;
const MAX_BODY_BYTES=8*1024*1024;
const MAX_WORKSPACE_FILES=1000;
const MAX_WORKSPACE_FILE_BYTES=512*1024;
const MAX_WORKSPACE_TOTAL_BYTES=16*1024*1024;
const SKIP_WORKSPACE_DIRS=new Set([".git","node_modules",".astra","dist","coverage",".cache"]);

function zeroPosition(node){
  return {line:Math.max(0,(node.line??1)-1),character:Math.max(0,(node.column??1)-1)};
}
function rangeFor(node,name,source){
  const start=zeroPosition(node);
  if(typeof source==="string"){
    const line=source.split("\n")[start.line]??"";
    const found=line.indexOf(String(name??""),start.character);
    if(found>=0)start.character=found;
  }
  return {start,end:{line:start.line,character:start.character+String(name??"").length}};
}
function collectSymbols(ast,uri,source){
  const symbols=[],seen=new Set();
  function visit(value){
    if(!value||typeof value!=="object"||seen.has(value))return;
    seen.add(value);
    if(DECLARATIONS.has(value.type)&&typeof value.name==="string"){
      const range=rangeFor(value,value.name,source);
      let detail="";
      if(value.type==="Declare")detail="value "+value.name+(value.annotation?": "+value.annotation:"");
      else if(value.type==="Function"){
        const params=(value.params??[]).map(p=>p.name+(p.annotation?": "+p.annotation:"")+(p.hasDefault?" = ...":"")).join(", ");
        detail=(value.async?"async ":"")+"fn "+value.name+"("+params+")"+(value.returnType?": "+value.returnType:"");
      }else if(value.type==="Class")detail="class "+value.name+(value.parent?" extends "+value.parent:"");
      else if(value.type==="TypeAlias")detail="type "+value.name+" = "+value.target;
      else if(value.type==="Import")detail="import "+value.source+" as "+value.name;
      symbols.push({name:value.name,type:value.type,detail,uri,range,selectionRange:range,node:value});
    }
    for(const [key,child] of Object.entries(value)){
      if(key==="line"||key==="column"||key==="token")continue;
      if(Array.isArray(child)){for(const item of child)visit(item);}
      else if(child&&typeof child==="object")visit(child);
    }
  }
  visit(ast);
  return symbols;
}
function sourcePosition(text,position){
  const lines=text.split("\n"),line=Math.max(0,Math.min(position?.line??0,lines.length-1));
  const character=Math.max(0,Math.min(position?.character??0,lines[line].length));
  let offset=0;for(let i=0;i<line;i++)offset+=lines[i].length+1;
  return offset+character;
}
function currentWord(text,position){
  const lines=text.split("\n"),line=lines[position?.line??0]??"";
  let character=Math.max(0,Math.min(position?.character??0,line.length));
  let start=character,end=character;
  while(start>0&&/[A-Za-z0-9_]/.test(line[start-1]))start--;
  while(end<line.length&&/[A-Za-z0-9_]/.test(line[end]))end++;
  return {word:line.slice(start,end),line,start,end,lineIndex:Math.max(0,Math.min(position?.line??0,lines.length-1))};
}
function diagnostic(message,code){
  let line=1,column=1,text=String(message);
  let match=text.match(/ASTRA\s+(\d+):(\d+):\s*([\s\S]*)/);
  if(match){line=Number(match[1]);column=Number(match[2]);text=match[3];}
  else{
    match=text.match(/^line\s+(\d+)(?:,\s*column\s+(\d+))?:\s*([\s\S]*)$/);
    if(match){line=Number(match[1]);column=Number(match[2]??1);text=match[3];}
  }
  return {
    range:{start:{line:Math.max(0,line-1),character:Math.max(0,column-1)},end:{line:Math.max(0,line-1),character:Math.max(0,column)}},
    severity:1,code,source:"ASTRA",message:text
  };
}
function analyzeDocument(doc){
  const diagnostics=[];
  let ast=null,symbols=[],tokens=[];
  try{
    tokens=new Lexer(doc.text).scan();
    ast=new Parser(tokens).parse();
    symbols=collectSymbols(ast,doc.uri,doc.text);
    try{new TypeChecker().check(ast);}
    catch(error){
      if(Array.isArray(error.diagnostics))for(const item of error.diagnostics)diagnostics.push(diagnostic(item,"ASTRA_TYPE"));
      else diagnostics.push(diagnostic(error.message,"ASTRA_TYPE"));
    }
  }catch(error){
    try{if(!tokens.length)tokens=new Lexer(doc.text).scan();}catch{}
    diagnostics.push(diagnostic(error.message,"ASTRA_SYNTAX"));
  }
  if(ast)diagnostics.push(...duplicateImportDiagnostics(ast,doc.text));
  doc.ast=ast;doc.tokens=tokens;doc.symbols=symbols;doc.diagnostics=diagnostics;
  return diagnostics;
}
function completionItems(doc,position,allDocuments){
  const offset=sourcePosition(doc.text,position),before=doc.text.slice(0,offset);
  const member=before.match(/\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)?$/);
  if(member){const target=importedDocument(doc,member[1],allDocuments);if(target){const prefix=member[2]??"";return target.symbols.filter(s=>s.node?.exported&&s.name.toLowerCase().startsWith(prefix.toLowerCase())).map(s=>({label:s.name,kind:KIND[s.type]??6,detail:s.detail})).slice(0,200);}const imported=doc.symbols.find(s=>s.type==="Import"&&s.name===member[1]&&s.node?.source==="std/random");if(imported){const prefix=member[2]??"";return RANDOM_MODULE_MEMBERS.filter(name=>name.toLowerCase().startsWith(prefix.toLowerCase())).map(label=>({label,kind:3,detail:"std/random function"}));}}
  const match=before.match(/[A-Za-z_][A-Za-z0-9_]*$/),prefix=match?match[0]:"";
  const candidates=[
    ...KEYWORDS.map(label=>({label,kind:14,detail:"ASTRA keyword"})),
    ...TYPES.map(label=>({label,kind:25,detail:"ASTRA type"})),
    ...MODULES.map(label=>({label,kind:9,detail:"Standard module"})),
    ...BUILTINS.map(label=>({label,kind:3,detail:"Standard library function"})),
    ...(doc.tokens??[]).filter(token=>token.type==="IDENT").map(token=>({label:token.value,kind:6,detail:"Identifier in this document"})),
    ...doc.symbols.map(symbol=>({label:symbol.name,kind:KIND[symbol.type]??6,detail:symbol.detail}))
  ];
  const unique=new Map();
  for(const item of candidates)if(item.label.toLowerCase().startsWith(prefix.toLowerCase())&&!unique.has(item.label))unique.set(item.label,item);
  return [...unique.values()].slice(0,200);
}
function hoverInfo(doc,position,allDocuments){
  const info=currentWord(doc.text,position),word=info.word;
  if(!word)return null;
  const member=info.line.slice(0,info.start).match(/\b([A-Za-z_][A-Za-z0-9_]*)\.\s*$/);
  if(member){const target=importedDocument(doc,member[1],allDocuments);const exported=target?.symbols.find(s=>s.name===word&&s.node?.exported);if(exported)return {contents:{kind:"markdown",value:"**"+exported.detail+"**\n\nExported by `"+target.uri+"`."},range:{start:{line:info.lineIndex,character:info.start},end:{line:info.lineIndex,character:info.end}}};}
  const symbol=[...doc.symbols].reverse().find(item=>item.name===word);
  if(symbol)return {contents:{kind:"markdown",value:"**"+symbol.detail+"**\n\nDefined in this document."},range:symbol.range};
  if(WORD_DOCS[word])return {contents:{kind:"markdown",value:"**"+word+"**\n\n"+WORD_DOCS[word]}};
  if(TYPES.includes(word))return {contents:{kind:"markdown",value:"ASTRA type: "+word}};
  return null;
}
function definitionLocation(doc,position,allDocuments){
  const info=currentWord(doc.text,position),word=info.word;if(!word)return null;
  const member=info.line.slice(0,info.start).match(/\b([A-Za-z_][A-Za-z0-9_]*)\.\s*$/);
  if(member){const target=importedDocument(doc,member[1],allDocuments);const exported=target?.symbols.find(s=>s.name===word&&s.node?.exported);if(exported)return {uri:target.uri,range:exported.selectionRange};}
  const imported=doc.symbols.find(s=>s.type==="Import"&&s.name===word);
  if(imported){const target=importedDocument(doc,word,allDocuments);if(target){const first=target.symbols.find(s=>s.node?.exported);return {uri:target.uri,range:first?.selectionRange??{start:{line:0,character:0},end:{line:0,character:0}}};}}
  const symbol=[...doc.symbols].reverse().find(s=>s.name===word);return symbol?{uri:doc.uri,range:symbol.selectionRange}:null;
}
function documentSymbols(doc){
  return doc.symbols.map(symbol=>({
    name:symbol.name,detail:symbol.detail,kind:KIND[symbol.type]??13,
    range:symbol.range,selectionRange:symbol.selectionRange
  }));
}

function uriToPath(uri){try{return fileURLToPath(uri);}catch{return null;}}
function workspaceFileUri(docUri,source,allDocuments){
  if(typeof source!=="string"||source.startsWith("std/"))return null;
  const file=uriToPath(docUri);if(!file)return null;
  const target=resolve(dirname(file),source),candidates=extname(target)?[target]:[target,target+".astra",resolve(target,"index.astra")];
  for(const candidate of candidates){const uri=pathToFileURL(candidate).href;if(allDocuments.has(uri))return uri;}
  return pathToFileURL(candidates[0]).href;
}
function importedDocument(doc,alias,allDocuments){
  const imported=doc.symbols.find(s=>s.type==="Import"&&s.name===alias);if(!imported)return null;
  const uri=workspaceFileUri(doc.uri,imported.node.source,allDocuments);return uri?allDocuments.get(uri)??null:null;
}
function scanWorkspace(roots){
  const index=new Map();let totalBytes=0;
  for(const rootUri of roots){
    const root=uriToPath(rootUri);if(!root)continue;
    function visit(directory){
      if(index.size>=MAX_WORKSPACE_FILES||totalBytes>=MAX_WORKSPACE_TOTAL_BYTES)return;
      let entries;try{entries=readdirSync(directory,{withFileTypes:true});}catch{return;}
      for(const entry of entries){
        if(index.size>=MAX_WORKSPACE_FILES||totalBytes>=MAX_WORKSPACE_TOTAL_BYTES)return;
        if(entry.isDirectory()){if(!SKIP_WORKSPACE_DIRS.has(entry.name)&&!entry.name.startsWith("."))visit(resolve(directory,entry.name));continue;}
        if(!entry.isFile()||!entry.name.toLowerCase().endsWith(".astra"))continue;
        const file=resolve(directory,entry.name),uri=pathToFileURL(file).href;
        try{const stat=lstatSync(file);if(!stat.isFile()||stat.size>MAX_WORKSPACE_FILE_BYTES||totalBytes+stat.size>MAX_WORKSPACE_TOTAL_BYTES)continue;
          const text=readFileSync(file,"utf8");totalBytes+=Buffer.byteLength(text,"utf8");
          const doc={uri,text,version:0,ast:null,tokens:[],symbols:[],diagnostics:[],workspaceIndexed:true};analyzeDocument(doc);index.set(uri,doc);
        }catch{}
      }
    }
    visit(root);
  }
  return index;
}
function workspaceSymbols(query,allDocuments){
  const needle=String(query??"").toLowerCase(),items=[];
  for(const doc of allDocuments.values())for(const symbol of doc.symbols){if(!needle||symbol.name.toLowerCase().includes(needle)){items.push({name:symbol.name,kind:KIND[symbol.type]??13,containerName:symbol.uri,location:{uri:symbol.uri,range:symbol.selectionRange}});if(items.length>=500)return items;}}
  return items;
}
function importedAliasAt(doc,position){
  const info=currentWord(doc.text,position);
  if(doc.symbols.some(s=>s.type==="Import"&&s.name===info.word))return info.word;
  const member=info.line.slice(0,info.start).match(/\b([A-Za-z_][A-Za-z0-9_]*)\.\s*$/);
  return member&&doc.symbols.some(s=>s.type==="Import"&&s.name===member[1])?member[1]:null;
}
function aliasRenameEdits(doc,alias,newName){
  const edits=[];
  for(let i=0;i<doc.tokens.length;i++){const token=doc.tokens[i];if(token.type!=="IDENT"||token.value!==alias)continue;
    if(doc.tokens[i-1]?.value!=="as"&&doc.tokens[i+1]?.value!==".")continue;
    edits.push({range:{start:{line:token.line-1,character:token.column-1},end:{line:token.line-1,character:token.column-1+alias.length}},newText:newName});
  }
  return edits;
}
function duplicateImportDiagnostics(ast,source){
  const seen=new Set(),out=[];for(const node of ast?.body??[]){if(node.type!=="Import")continue;const key=node.source+"\0"+node.name;if(seen.has(key)){out.push({range:rangeFor(node,node.name,source),severity:2,code:"ASTRA_DUPLICATE_IMPORT",source:"ASTRA",message:"Duplicate import declaration '"+node.name+"'."});}else seen.add(key);}return out;
}
function duplicateImportCodeActions(doc,range){
  const lines=doc.text.split("\n"),seen=new Set(),edits=[];
  for(let line=0;line<lines.length;line++){const match=lines[line].match(/^\s*import\s+"([^"]+)"\s+as\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/);if(!match)continue;const key=match[1]+"\0"+match[2];if(seen.has(key)){if(!range||(line>=range.start.line&&line<=range.end.line))edits.push({range:{start:{line,character:0},end:{line,character:lines[line].length}},newText:""});}else seen.add(key);}
  return edits.length?[{title:"Remove duplicate ASTRA imports",kind:"quickfix",edit:{changes:{[doc.uri]:edits}}}]:[];
}

export function createLanguageServer(input,output){
  const documents=new Map();
  let workspaceRoots=[],workspaceIndex=new Map();
  let buffer=Buffer.alloc(0),expectedLength=null,shutdown=false,disposed=false;
  function refreshWorkspace(){workspaceIndex=scanWorkspace(workspaceRoots);}
  function allDocuments(){const all=new Map(workspaceIndex);for(const [uri,doc] of documents)all.set(uri,doc);return all;}
  function send(message){
    const body=Buffer.from(JSON.stringify(message),"utf8");
    output.write(Buffer.from("Content-Length: "+body.length+"\r\n\r\n","ascii"));
    output.write(body);
  }
  function response(id,result){send({jsonrpc:"2.0",id,result});}
  function errorResponse(id,code,message){send({jsonrpc:"2.0",id,error:{code,message}});}
  function notify(method,params){send({jsonrpc:"2.0",method,params});}
  function publish(doc){
    notify("textDocument/publishDiagnostics",{uri:doc.uri,version:doc.version,diagnostics:analyzeDocument(doc)});
  }
  function document(uri){
    return documents.get(uri)??workspaceIndex.get(uri)??{uri,text:"",version:0,ast:null,tokens:[],symbols:[],diagnostics:[]};
  }
  function handle(message){
    const method=message.method,params=message.params??{},id=message.id;
    if(method==="initialize"){
      workspaceRoots=(params.workspaceFolders??[]).map(folder=>folder?.uri).filter(Boolean);
      if(!workspaceRoots.length&&params.rootUri)workspaceRoots=[params.rootUri];
      refreshWorkspace();
      response(id,{
        capabilities:{
          textDocumentSync:1,
          completionProvider:{resolveProvider:false,triggerCharacters:["."]},
          hoverProvider:true,
          definitionProvider:true,
          documentSymbolProvider:true,
          workspaceSymbolProvider:{resolveProvider:false},
          referencesProvider:true,
          renameProvider:{prepareProvider:true},
          codeActionProvider:{codeActionKinds:["quickfix"]},
          workspace:{workspaceFolders:{supported:true,changeNotifications:true}}
        },
        serverInfo:{name:"ASTRA Language Server",version:"1.0.0"}
      });
      return;
    }
    if(method==="initialized"||method==="$/setTrace")return;
    if(method==="workspace/didChangeWorkspaceFolders"){for(const folder of params.event?.removed??[])workspaceRoots=workspaceRoots.filter(uri=>uri!==folder.uri);for(const folder of params.event?.added??[])if(folder?.uri&&!workspaceRoots.includes(folder.uri))workspaceRoots.push(folder.uri);refreshWorkspace();return;}
    if(method==="workspace/didChangeWatchedFiles"){refreshWorkspace();return;}
    if(method==="workspace/symbol"){response(id,workspaceSymbols(params.query,allDocuments()));return;}
    if(method==="shutdown"){shutdown=true;response(id,null);return;}
    if(method==="exit"){disposed=true;return;}
    if(method==="textDocument/didOpen"){
      const item=params.textDocument??{},previous=documents.get(item.uri);
      if(item.version!==undefined&&!Number.isInteger(item.version))return;
      const version=Number.isInteger(item.version)?item.version:0;
      if(previous&&version<=previous.version)return;
      const doc={uri:item.uri,text:String(item.text??""),version,ast:null,symbols:[],diagnostics:[]};
      documents.set(doc.uri,doc);publish(doc);return;
    }
    if(method==="textDocument/didChange"){
      const item=params.textDocument??{},doc=documents.get(item.uri);
      if(doc){
        if(item.version!==undefined&&!Number.isInteger(item.version))return;
        const nextVersion=Number.isInteger(item.version)?item.version:doc.version+1;
        if(nextVersion<=doc.version)return;
        const changes=params.contentChanges??[];
        if(changes.length)doc.text=String(changes[changes.length-1].text??"");
        doc.version=nextVersion;publish(doc);
      }
      return;
    }
    if(method==="textDocument/didClose"){
      const uri=params.textDocument?.uri;
      if(uri){documents.delete(uri);notify("textDocument/publishDiagnostics",{uri,diagnostics:[]});}
      return;
    }
    if(method==="textDocument/completion"){
      const doc=document(params.textDocument?.uri);
      response(id,{isIncomplete:false,items:completionItems(doc,params.position??{},allDocuments())});return;
    }
    if(method==="textDocument/hover"){
      const doc=document(params.textDocument?.uri);
      response(id,hoverInfo(doc,params.position??{},allDocuments()));return;
    }
    if(method==="textDocument/definition"){
      const doc=document(params.textDocument?.uri);
      response(id,definitionLocation(doc,params.position??{},allDocuments()));return;
    }
    if(method==="textDocument/documentSymbol"){
      const doc=document(params.textDocument?.uri);
      response(id,documentSymbols(doc));return;
    }
    if(method==="textDocument/codeAction"){const doc=document(params.textDocument?.uri);response(id,duplicateImportCodeActions(doc,params.range));return;}
    if(method==="textDocument/prepareRename"){const doc=document(params.textDocument?.uri),alias=importedAliasAt(doc,params.position??{});if(!alias){response(id,null);return;}const info=currentWord(doc.text,params.position??{});response(id,{range:{start:{line:info.lineIndex,character:info.start},end:{line:info.lineIndex,character:info.end}},placeholder:info.word||alias});return;}
    if(method==="textDocument/rename"){const doc=document(params.textDocument?.uri),alias=importedAliasAt(doc,params.position??{}),newName=String(params.newName??"");if(!alias||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newName)||KEYWORDS.includes(newName)){errorResponse(id,-32602,"Rename is supported for imported module aliases and requires a valid non-keyword identifier.");return;}if(doc.symbols.some(s=>s.name===newName&&s.name!==alias)){errorResponse(id,-32602,"The new name conflicts with an existing declaration.");return;}const edits=aliasRenameEdits(doc,alias,newName);response(id,edits.length?{changes:{[doc.uri]:edits}}:null);return;}
    if(method==="textDocument/references"){const doc=document(params.textDocument?.uri),alias=importedAliasAt(doc,params.position??{}),info=currentWord(doc.text,params.position??{}),name=alias??info.word;if(!name){response(id,[]);return;}const symbol=doc.symbols.find(s=>s.name===name),includeDeclaration=params.context?.includeDeclaration===true,locations=[];for(let i=0;i<doc.tokens.length;i++){const token=doc.tokens[i];if(token.type!=="IDENT"||token.value!==name)continue;const isAliasToken=doc.symbols.some(s=>s.type==="Import"&&s.name===name)&&(doc.tokens[i-1]?.value==="as"||doc.tokens[i+1]?.value===".");if(alias&&!isAliasToken)continue;const range={start:{line:token.line-1,character:token.column-1},end:{line:token.line-1,character:token.column-1+name.length}};const isDeclaration=symbol&&range.start.line===symbol.selectionRange.start.line&&range.start.character===symbol.selectionRange.start.character;if(isDeclaration&&!includeDeclaration)continue;locations.push({uri:doc.uri,range});}response(id,locations);return;}
    if(id!==undefined)errorResponse(id,-32601,"Method not found: "+method);
  }
  function onData(chunk){
    if(disposed)return;
    buffer=Buffer.concat([buffer,Buffer.from(chunk)]);
    while(true){
      if(expectedLength===null){
        const separator=buffer.indexOf("\r\n\r\n");
        if(separator<0){if(buffer.length>MAX_HEADER_BYTES)buffer=Buffer.alloc(0);return;}
        if(separator>MAX_HEADER_BYTES){buffer=buffer.subarray(separator+4);continue;}
        const header=buffer.subarray(0,separator).toString("ascii");
        const lengthHeaders=header.split("\r\n").filter(line=>/^Content-Length\s*:/i.test(line));
        const match=lengthHeaders.length===1?lengthHeaders[0].match(/^Content-Length\s*:\s*(\d+)\s*$/i):null;
        if(!match){buffer=buffer.subarray(separator+4);continue;}
        expectedLength=Number(match[1]);
        buffer=buffer.subarray(separator+4);
        if(!Number.isSafeInteger(expectedLength)||expectedLength<0||expectedLength>MAX_BODY_BYTES){
          expectedLength=null;buffer=Buffer.alloc(0);return;
        }
      }
      if(buffer.length<expectedLength)return;
      const body=buffer.subarray(0,expectedLength).toString("utf8");
      buffer=buffer.subarray(expectedLength);expectedLength=null;
      try{handle(JSON.parse(body));}
      catch(error){errorResponse(null,-32603,"ASTRA language server error: "+error.message);}
    }
  }
  input.on("data",onData);
  return {
    dispose(){disposed=true;input.off("data",onData);documents.clear();},
    get isShutdown(){return shutdown;},
    get documentCount(){return documents.size;}
  };
}
export function startLanguageServer(){
  return createLanguageServer(process.stdin,process.stdout);
}
