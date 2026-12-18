import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { createLanguageServer } from "../src/lsp.js";

function client(){
  const input=new PassThrough(),output=new PassThrough();
  const chunks=[];output.on("data",chunk=>chunks.push(Buffer.from(chunk)));
  const server=createLanguageServer(input,output);
  function send(message){
    const body=Buffer.from(JSON.stringify(message),"utf8");
    input.write(Buffer.concat([Buffer.from("Content-Length: "+body.length+"\r\n\r\n","ascii"),body]));
    const result=Buffer.concat(chunks);chunks.length=0;
    const text=result.toString("utf8"),messages=[];
    let rest=text;
    while(rest.includes("\r\n\r\n")){
      const split=rest.indexOf("\r\n\r\n"),header=rest.slice(0,split),match=header.match(/Content-Length:\s*(\d+)/i);
      if(!match)break;
      const start=split+4,length=Number(match[1]),payload=Buffer.from(rest.slice(start),"utf8");
      if(payload.length<length)break;
      messages.push(JSON.parse(payload.subarray(0,length).toString("utf8")));
      rest=payload.subarray(length).toString("utf8");
    }
    return messages;
  }
  function raw(value){input.write(Buffer.from(value));const result=Buffer.concat(chunks);chunks.length=0;return result.toString("utf8");}
  return {send,raw,server,close(){server.dispose();input.destroy();output.destroy();}};
}

test("LSP initializes with sync, completion, hover and definition capabilities",()=>{
  const c=client();
  try{
    const messages=c.send({jsonrpc:"2.0",id:1,method:"initialize",params:{}});
    const result=messages.find(m=>m.id===1)?.result;
    assert.equal(result.serverInfo.name,"ASTRA Language Server");
    assert.equal(result.capabilities.textDocumentSync,1);
    assert.equal(result.capabilities.completionProvider.resolveProvider,false);
    assert.equal(result.capabilities.hoverProvider,true);
    assert.equal(result.capabilities.definitionProvider,true);
  }finally{c.close();}
});

test("LSP publishes type and syntax diagnostics for opened documents",()=>{
  const c=client();
  try{
    const messages=c.send({jsonrpc:"2.0",method:"textDocument/didOpen",params:{
      textDocument:{uri:"file:///test.astra",languageId:"astra",version:1,text:'value amount: number := "wrong"'}
    }});
    const diagnostics=messages.find(m=>m.method==="textDocument/publishDiagnostics")?.params.diagnostics??[];
    assert.equal(diagnostics[0].code,"ASTRA_TYPE");
    assert.ok(diagnostics[0].message.length>0);
    const hoverMessages=c.send({jsonrpc:"2.0",id:2,method:"textDocument/hover",params:{
      textDocument:{uri:"file:///test.astra"},position:{line:0,character:7}
    }});
    assert.ok(hoverMessages.find(m=>m.id===2)?.result.contents.value.includes("amount"));
    const parseClient=client();
    try{
      const parseMessages=parseClient.send({jsonrpc:"2.0",method:"textDocument/didOpen",params:{
        textDocument:{uri:"file:///bad.astra",languageId:"astra",version:1,text:"value ="}
      }});
      assert.equal(parseMessages[0].params.diagnostics[0].code,"ASTRA_SYNTAX");
    }finally{parseClient.close();}
  }finally{c.close();}
});

test("LSP completion returns ASTRA keywords, types and project symbols",()=>{
  const c=client();
  try{
    c.send({jsonrpc:"2.0",method:"textDocument/didOpen",params:{
      textDocument:{uri:"file:///completion.astra",languageId:"astra",version:1,text:"fn calculate(x: number): number\nreturn x\nend\nspeak "}
    }});
    const messages=c.send({jsonrpc:"2.0",id:3,method:"textDocument/completion",params:{
      textDocument:{uri:"file:///completion.astra"},position:{line:3,character:6}
    }});
    const items=messages.find(m=>m.id===3)?.result.items??[];
    assert.ok(items.some(item=>item.label==="calculate"));
    assert.ok(items.some(item=>item.label==="class"));
    assert.ok(items.some(item=>item.label==="number"));
  }finally{c.close();}
});

test("LSP definition resolves declarations at their identifier positions",()=>{
  const c=client();
  try{
    c.send({jsonrpc:"2.0",method:"textDocument/didOpen",params:{
      textDocument:{uri:"file:///definition.astra",languageId:"astra",version:1,text:"value counter: number := 1\nspeak counter"}
    }});
    const messages=c.send({jsonrpc:"2.0",id:4,method:"textDocument/definition",params:{
      textDocument:{uri:"file:///definition.astra"},position:{line:1,character:8}
    }});
    const location=messages.find(m=>m.id===4)?.result;
    assert.equal(location.uri,"file:///definition.astra");
    assert.deepEqual(location.range.start,{line:0,character:6});
  }finally{c.close();}
});

test("LSP ignores stale document changes instead of reverting newer text",()=>{
  const c=client();
  try{
    c.send({jsonrpc:"2.0",method:"textDocument/didOpen",params:{
      textDocument:{uri:"file:///stale.astra",languageId:"astra",version:5,text:"value alpha := 1"}
    }});
    c.send({jsonrpc:"2.0",method:"textDocument/didChange",params:{
      textDocument:{uri:"file:///stale.astra",version:4},
      contentChanges:[{text:"value beta := 2"}]
    }});
    const messages=c.send({jsonrpc:"2.0",id:9,method:"textDocument/completion",params:{
      textDocument:{uri:"file:///stale.astra"},position:{line:0,character:11}
    }});
    const items=messages.find(message=>message.id===9)?.result?.items??[];
    assert.ok(items.some(item=>item.label==="alpha"));
    assert.ok(!items.some(item=>item.label==="beta"));
  }finally{c.close();}
});

test("LSP discards oversized unterminated headers and remains usable",()=>{
  const c=client();
  try{
    c.raw("X".repeat(17*1024));
    const messages=c.send({jsonrpc:"2.0",id:10,method:"initialize",params:{}});
    const result=messages.find(message=>message.id===10)?.result;
    assert.equal(result.serverInfo.name,"ASTRA Language Server");
  }finally{c.close();}
});

test("LSP rejects ambiguous duplicate Content-Length headers and recovers",()=>{
  const c=client();
  try{
    c.raw("Content-Length: 1\\r\\nContent-Length: 999\\r\\n\\r\\n");
    const messages=c.send({jsonrpc:"2.0",id:11,method:"initialize",params:{}});
    assert.equal(messages.find(message=>message.id===11)?.result?.serverInfo?.name,"ASTRA Language Server");
  }finally{c.close();}
});

test("LSP ignores document changes with invalid non-integer versions",()=>{
  const c=client();
  try{
    c.send({jsonrpc:"2.0",method:"textDocument/didOpen",params:{
      textDocument:{uri:"file:///invalid-version.astra",languageId:"astra",version:3,text:"value alpha := 1"}
    }});
    c.send({jsonrpc:"2.0",method:"textDocument/didChange",params:{
      textDocument:{uri:"file:///invalid-version.astra",version:"4"},
      contentChanges:[{text:"value beta := 2"}]
    }});
    const messages=c.send({jsonrpc:"2.0",id:12,method:"textDocument/completion",params:{
      textDocument:{uri:"file:///invalid-version.astra"},position:{line:0,character:11}
    }});
    const items=messages.find(message=>message.id===12)?.result?.items??[];
    assert.ok(items.some(item=>item.label==="alpha"));
    assert.ok(!items.some(item=>item.label==="beta"));
  }finally{c.close();}
});
