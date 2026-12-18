import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PackageManager } from "../src/package-manager.js";

async function installWithRange(version,range){
  const directory=await mkdtemp(join(tmpdir(),"astra-semver-boundary-"));
  try{
    const project=join(directory,"project");
    const root=join(directory,"root");
    const library=join(root,"vendor","library");
    await mkdir(project,{recursive:true});
    await mkdir(library,{recursive:true});
    await writeFile(join(library,"astra-package.json"),JSON.stringify({
      name:"library",version,entry:"main.astra"
    }));
    await writeFile(join(library,"main.astra"),"speak 1\n");
    await writeFile(join(root,"astra-package.json"),JSON.stringify({
      name:"root",version:"1.0.0",entry:"main.astra",
      dependencies:{library:{path:"vendor/library",version:range}}
    }));
    await writeFile(join(root,"main.astra"),"speak 2\n");
    const manager=new PackageManager(project);
    await manager.init("range-test");
    return await manager.add("root",root);
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
}

test("rejects wildcard ranges with concrete components after the wildcard",async()=>{
  for(const range of ["1.x.3","1.*.3","x.2","*.2.3"]){
    await assert.rejects(installWithRange("1.2.3",range),
      /supported semver range/,range+" must not broaden to an unintended range");
  }
});

test("rejects invalid prerelease and build metadata identifiers",async()=>{
  for(const version of ["1.0.0-01","1.0.0-alpha..beta","1.0.0+build..2"]){
    await assert.rejects(installWithRange(version,"*"),
      /exact semantic version/,version+" is not a valid safe semantic version");
  }
});

test("compares arbitrarily long numeric prerelease identifiers without Number precision loss",async()=>{
  await assert.rejects(
    installWithRange("1.0.0-9007199254740992",">1.0.0-9007199254740993"),
    /requires version/
  );
  await installWithRange("1.0.0-9007199254740993",">1.0.0-9007199254740992");
});

test("compares core version components beyond JavaScript's safe integer range",async()=>{
  await installWithRange(
    "9007199254740993.0.0",
    ">9007199254740992.0.0 <9007199254740994.0.0"
  );
  await installWithRange(
    "9007199254740991.999.0",
    "^9007199254740991.0.0"
  );
});

test("rejects unbounded semantic-version tokens and range expressions",async()=>{
  await assert.rejects(installWithRange("1".repeat(300)+".0.0","*"),/exact semantic version/);
  await assert.rejects(installWithRange("1.0.0","1".repeat(4100)),/supported semver range/);
});

test("build metadata does not change semantic-version range precedence",async()=>{
  await installWithRange("1.2.3+build.2","1.2.3+build.1");
});
