import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cliPath=resolve("bin/astra.js");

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
    const result=spawnSync(process.execPath,[cliPath,"debug",file],{
      encoding:"utf8",
      input:"b 3\nc\nw answer\nn\nstack\nc\n",
      timeout:15000
    });
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/Added breakpoint at line 3/);
    assert.match(result.stdout,/Watching: answer/);
    assert.match(result.stdout,/watch: answer = 2/);
    assert.match(result.stdout,/calculate/);
    assert.match(result.stdout,/Debug session finished/);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});
