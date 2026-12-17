import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const cliPath=resolve("bin/astra.js");

async function runSource(source){
  const directory=await mkdtemp(join(tmpdir(),"astra-test-runner-"));
  try{
    const file=join(directory,"suite.astra");
    await writeFile(file,source,"utf8");
    return spawnSync(process.execPath,[cliPath,"test",file],{encoding:"utf8",timeout:15000});
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
}

test("astra test discovers and runs synchronous and asynchronous suites",async()=>{
  const result=await runSource([
    'import "std/test" as test',
    'import "std/async" as async',
    "fn test_addition()",
    "test.equal(2 + 2, 4)",
    "end",
    "async fn test_async_resolution()",
    'test.equal(await async.resolve("ready"), "ready")',
    "end"
  ].join("\n"));
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/PASS test_addition/);
  assert.match(result.stdout,/PASS test_async_resolution/);
  assert.match(result.stdout,/Tests: 2 \\| passed: 2 \\| failed: 0/);
});

test("astra test reports each failed case and returns a nonzero exit status",async()=>{
  const result=await runSource([
    'import "std/test" as test',
    "fn test_a_failure()",
    'test.equal(1, 2, "intentional mismatch")',
    "end",
    "fn test_z_success()",
    "test.assert(true)",
    "end"
  ].join("\n"));
  assert.equal(result.status,1);
  assert.match(result.stderr,/FAIL test_a_failure: intentional mismatch/);
  assert.match(result.stdout,/PASS test_z_success/);
  assert.match(result.stdout,/Tests: 2 \\| passed: 1 \\| failed: 1/);
});

test("astra test rejects files without top-level test functions",async()=>{
  const result=await runSource("value answer := 42\nspeak answer");
  assert.equal(result.status,1);
  assert.match(result.stderr,/No test functions found/);
});
