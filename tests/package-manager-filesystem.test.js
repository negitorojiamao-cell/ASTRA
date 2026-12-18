import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PackageManager } from "../src/package-manager.js";

test("package manager rejects non-regular filesystem entries",async t=>{
  if(process.platform==="win32"){t.skip("named pipes are not created with mkfifo on Windows");return;}
  const directory=await mkdtemp(join(tmpdir(),"astra-package-special-file-"));
  try{
    const project=join(directory,"project"),source=join(directory,"source");
    await mkdir(project);await mkdir(source);
    await writeFile(join(source,"astra-package.json"),JSON.stringify({
      name:"unsafe",version:"1.0.0",entry:"main.astra"
    }));
    await writeFile(join(source,"main.astra"),"speak 1\n");
    const fifo=spawnSync("mkfifo",[join(source,"pipe")],{encoding:"utf8"});
    if(fifo.error||fifo.status!==0){t.skip("mkfifo is unavailable in this environment");return;}
    const manager=new PackageManager(project);
    await manager.init("filesystem-test");
    await assert.rejects(manager.add("unsafe",source),/unsupported filesystem entry/);
    assert.deepEqual(await manager.readManifest().then(value=>Object.keys(value.dependencies)),[]);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
});
