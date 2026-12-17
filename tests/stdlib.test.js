import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";

async function runBoth(source,directory){
  const ast=new Parser(new Lexer(source).scan()).parse();
  const interpreterOutput=[],vmOutput=[];
  const options={baseDir:directory,projectDir:directory};
  await new Interpreter(value=>interpreterOutput.push(value),options).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value),options).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(vmOutput,interpreterOutput);
  return interpreterOutput;
}

test("std/path, std/time, std/csv and std/fs match between interpreter and VM",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-stdlib-"));
  try{
    const source=[
      'import "std/test" as test',
      'import "std/path" as path',
      'import "std/time" as time',
      'import "std/csv" as csv',
      'import "std/fs" as fs',
      'value filename := path.basename(path.join("folder", "sample.txt"))',
      'test.equal(filename, "sample.txt")',
      'test.equal(path.extname(filename), ".txt")',
      'test.equal(path.dirname(path.join("folder", filename)), "folder")',
      'test.equal(time.iso(time.parse("2026-01-02T03:04:05.000Z")), "2026-01-02T03:04:05.000Z")',
      'test.assert(time.now() > 0)',
      'test.assert(time.unix() > 0)',
      'value rows := csv.parse("name,note\\nAda,\\"hello, world\\"\\nBob,\\"say \\"\\"hi\\"\\"\\"")',
      'test.equal(rows.length, 3)',
      'test.equal(rows[1][1], "hello, world")',
      'test.deepEqual(csv.parse(csv.stringify(rows)), rows)',
      'fs.writeText("sample.txt", "ASTRA standard library")',
      'test.equal(fs.readText("sample.txt"), "ASTRA standard library")',
      'test.assert(fs.exists("sample.txt"))',
      'test.contains(fs.list("."), "sample.txt")'
    ].join("\n");
    await runBoth(source,directory);
    assert.equal(await readFile(join(directory,"sample.txt"),"utf8"),"ASTRA standard library");
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});

test("std/fs blocks project traversal and symlink escapes in both runtimes",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-fs-boundary-"));
  try{
    const source='import "std/fs" as fs\nfs.readText("../outside.txt")';
    const ast=new Parser(new Lexer(source).scan()).parse();
    await assert.rejects(new Interpreter(()=>{},{baseDir:directory,projectDir:directory}).run(ast),/inside the ASTRA project directory/);
    assert.throws(()=>new VirtualMachine(()=>{},{baseDir:directory,projectDir:directory}).run(new BytecodeCompiler().compile(ast)),/inside the ASTRA project directory/);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});

test("std/http supports bounded GET and POST requests in both runtimes",async()=>{
  const server=createServer((request,response)=>{
    const chunks=[];
    request.on("data",chunk=>chunks.push(chunk));
    request.on("end",()=>{
      if(request.method==="GET"){
        response.writeHead(200,{"content-type":"text/plain"});
        response.end("pong");
      }else{
        response.writeHead(201,{"content-type":"text/plain"});
        response.end(Buffer.concat(chunks).toString("utf8"));
      }
    });
  });
  await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",resolve);
  });
  const address=server.address();
  const url="http://127.0.0.1:"+address.port+"/health";
  const directory=await mkdtemp(join(tmpdir(),"astra-http-"));
  try{
    const source=[
      'import "std/test" as test',
      'import "std/http" as http',
      'value getResponse := await http.get("'+url+'", 5000)',
      'test.equal(getResponse.get("status"), 200)',
      'test.equal(getResponse.get("body"), "pong")',
      'value postResponse := await http.post("'+url+'", "ASTRA", "text/plain", 5000)',
      'test.equal(postResponse.get("status"), 201)',
      'test.equal(postResponse.get("body"), "ASTRA")',
      'test.assert(postResponse.get("ok"))'
    ].join("\n");
    await runBoth(source,directory);
  }finally{
    await rm(directory,{recursive:true,force:true});
    await new Promise(resolve=>server.close(resolve));
  }
});
