import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cliPath=resolve("bin/astra.js");

async function runInteractive(file,responses,command="debug",flags=[]){
  const child=spawn(process.execPath,[cliPath,command,file,...flags],{stdio:["pipe","pipe","pipe"]});
  let stdout="",stderr="",sent=0;
  const marker=" (s=step, n=over";
  const timer=setTimeout(()=>child.kill("SIGKILL"),10000);
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data",chunk=>{
    stdout+=chunk;
    const prompts=stdout.split(marker).length-1;
    while(sent<prompts&&sent<responses.length){
      child.stdin.write(responses[sent]+"\n");
      sent++;
    }
  });
  child.stderr.on("data",chunk=>{stderr+=chunk;});
  const result=await new Promise(resolveResult=>{
    child.on("close",(status,signal)=>resolveResult({status,signal,stdout,stderr,sent}));
    child.on("error",error=>resolveResult({status:null,signal:null,stdout,stderr:stderr+error.message,sent}));
  });
  clearTimeout(timer);
  return result;
}

test("debugger supports breakpoints, watches, call-stack inspection and step-over",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-debugger-"));
  try{
    const file=join(directory,"debug.astra");
    await writeFile(file,[
      "speak 1",
      "fn calculate()",
      "  value answer := 2",
      "  return answer + 1",
      "end",
      "speak calculate()",
      "speak 4"
    ].join("\n"),"utf8");
    const result=await runInteractive(file,["b 4","c","w answer","stack","n","c"]);
    assert.equal(result.status,0,"signal="+result.signal+" sent="+result.sent+"\nSTDOUT:\n"+result.stdout+"\nSTDERR:\n"+result.stderr);
    assert.equal(result.sent,6,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/Added breakpoint at line 4/);
    assert.match(result.stdout,/Watching: answer/);
    assert.match(result.stdout,/watch: answer = 2/);
    assert.match(result.stdout,/calculate/);
    assert.match(result.stdout,/Debug session finished/);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});

test("debugger supports conditional breakpoints, listing and expression evaluation",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-debugger-condition-"));
  try{
    const file=join(directory,"condition.astra");
    await writeFile(file,[
      "value total := 0",
      "for item in [1, 2, 3] do",
      "  total += item",
      "end",
      "speak total"
    ].join("\n"),"utf8");
    const result=await runInteractive(file,["b 3 if item == 2","c","p total + item","bl","c"]);
    assert.equal(result.status,0,"signal="+result.signal+"\nSTDOUT:\n"+result.stdout+"\nSTDERR:\n"+result.stderr);
    assert.match(result.stdout,/Added breakpoint at line 3 if item == 2/);
    assert.match(result.stdout,/= 3/);
    assert.match(result.stdout,/3 if item == 2/);
    assert.match(result.stdout,/Debug session finished/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test("debugger rejects invalid conditional breakpoint expressions without terminating",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-debugger-invalid-"));
  try{
    const file=join(directory,"invalid.astra");
    await writeFile(file,"speak 1\nspeak 2","utf8");
    const result=await runInteractive(file,["b 2 if (","c"]);
    assert.equal(result.status,0,"STDOUT:\n"+result.stdout+"\nSTDERR:\n"+result.stderr);
    assert.match(result.stdout,/Invalid breakpoint condition/);
    assert.match(result.stdout,/Debug session finished/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test("CLI sends VM debugger controls through ADP",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-debugger-vm-"));
  try{
    const file=join(directory,"vm-debug.astra");
    await writeFile(file,"value answer := 40 + 2\nspeak answer","utf8");
    const result=await runInteractive(file,["b 2 if answer == 42","c","p answer + 1","c"],"vm",["--debug"]);
    assert.equal(result.status,0,"signal="+result.signal+" sent="+result.sent+"\nSTDOUT:\n"+result.stdout+"\nSTDERR:\n"+result.stderr);
    assert.equal(result.sent,4,result.stdout+"\n"+result.stderr);
    assert.match(result.stdout,/Added breakpoint at line 2 if answer == 42/);
    assert.match(result.stdout,/Stopped \(breakpoint\) at 2:/);
    assert.match(result.stdout,/= 43/);
    assert.match(result.stdout,/Debug session finished/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test("debug command can select the VM engine",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"astra-debugger-debug-vm-"));
  try{
    const file=join(directory,"debug-vm.astra");
    await writeFile(file,"value answer := 6 * 7\nspeak answer","utf8");
    const result=await runInteractive(file,["c"],"debug",["--vm"]);
    assert.equal(result.status,0,"signal="+result.signal+"\nSTDOUT:\n"+result.stdout+"\nSTDERR:\n"+result.stderr);
    assert.match(result.stdout,/output: 42/);
    assert.match(result.stdout,/Debug session finished/);
  }finally{await rm(directory,{recursive:true,force:true});}
});
