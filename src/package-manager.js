import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir, cp, rm, access, readdir, lstat, realpath, mkdtemp, rename } from "node:fs/promises";
import { resolve, join, relative, isAbsolute, sep } from "node:path";

const VALID=/^[a-z][a-z0-9_-]{0,39}$/;
const MAX_VERSION_LENGTH=256;
const MAX_RANGE_LENGTH=4096;
const PRERELEASE_IDENTIFIER="(?:0|[1-9]\\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)";
const BUILD_IDENTIFIER="[0-9A-Za-z-]+";
const VERSION_PATTERN="(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-("+PRERELEASE_IDENTIFIER+"(?:\\."+PRERELEASE_IDENTIFIER+")*))?(?:\\+("+BUILD_IDENTIFIER+"(?:\\."+BUILD_IDENTIFIER+")*))?";
const VALID_VERSION=new RegExp("^"+VERSION_PATTERN+"$");
const VALID_PARTIAL=/^(?:0|[1-9]\d*|[xX*])(?:\.(?:0|[1-9]\d*|[xX*])){0,2}$/;
function parseVersion(value){
  if(typeof value!=="string"||value.length>MAX_VERSION_LENGTH)return null;
  const match=value.match(VALID_VERSION);
  if(!match)return null;
  const major=BigInt(match[1]),minor=BigInt(match[2]),patch=BigInt(match[3]);
  return {major,minor,patch,prerelease:match[4]??null,build:match[5]??null};
}
function comparePrerelease(left,right){
  if(left===null&&right===null)return 0;
  if(left===null)return 1;
  if(right===null)return -1;
  const a=left.split("."),b=right.split(".");
  for(let index=0;index<Math.max(a.length,b.length);index++){
    if(a[index]===undefined)return -1;
    if(b[index]===undefined)return 1;
    if(a[index]===b[index])continue;
    const an=/^\d+$/.test(a[index]),bn=/^\d+$/.test(b[index]);
    if(an&&bn){
      if(a[index].length!==b[index].length)return a[index].length<b[index].length?-1:1;
      return a[index]<b[index]?-1:1;
    }
    if(an!==bn)return an?-1:1;
    return a[index]<b[index]?-1:1;
  }
  return 0;
}
function compareVersion(left,right){
  const a=parseVersion(left),b=parseVersion(right);
  if(!a||!b)throw new Error("Cannot compare invalid semantic versions");
  for(const field of ["major","minor","patch"]){
    if(a[field]!==b[field])return a[field]<b[field]?-1:1;
  }
  return comparePrerelease(a.prerelease,b.prerelease);
}
function validPartial(value){
  if(value.length>MAX_VERSION_LENGTH||!VALID_PARTIAL.test(value))return false;
  const parts=value.split(".");
  let wildcardSeen=false;
  for(const part of parts){
    const wildcard=part==="*"||/^[xX]$/.test(part);
    if(wildcard)wildcardSeen=true;
    else{
      if(wildcardSeen)return false;
    }
  }
  return true;
}
function validRangeToken(token){
  if(token==="*"||/^[xX]$/.test(token))return true;
  if(token[0]==="^"||token[0]==="~")return parseVersion(token.slice(1))!==null;
  const match=token.match(/^(>=|<=|>|<|=)?(.+)$/);
  if(!match)return false;
  const operator=match[1]??"";
  const value=match[2];
  if(parseVersion(value))return true;
  return !operator&&validPartial(value);
}
function assertVersionRange(value,label){
  if(typeof value!=="string"||value.length>MAX_RANGE_LENGTH||!value.trim()||!value.split(/\s*\|\|\s*/).every(group=>group.trim().split(/\s+/).every(validRangeToken))){
    throw new Error(label+" must be an exact version or supported semver range (for example 1.2.3, ^1.2.0, ~1.2.0, >=1.0.0 <2.0.0, or 1.x)");
  }
  return value;
}
function satisfiesVersion(actual,range){
  assertVersion(actual,"Installed version");
  assertVersionRange(range,"Version range");
  if(parseVersion(range))return compareVersion(actual,range)===0;
  const version=parseVersion(actual);
  return range.split(/\s*\|\|\s*/).some(group=>{
    const tokens=group.trim().split(/\s+/);
    if(tokens.length===1){
      const token=tokens[0];
      if(token==="*"||/^[xX]$/.test(token))return version.prerelease===null;
      const prefix=token[0];
      if(prefix==="^"||prefix==="~"){
        const lowerText=token.slice(1),lower=parseVersion(lowerText);
        if(compareVersion(actual,lowerText)<0)return false;
        if(version.prerelease!==null&&lower.prerelease===null)return false;
        if(version.prerelease!==null&&
          (version.major!==lower.major||version.minor!==lower.minor||version.patch!==lower.patch))return false;
        let upper;
        if(prefix==="~")upper={major:lower.major,minor:lower.minor+1n,patch:0n};
        else if(lower.major>0n)upper={major:lower.major+1n,minor:0n,patch:0n};
        else if(lower.minor>0n)upper={major:0n,minor:lower.minor+1n,patch:0n};
        else upper={major:0n,minor:0n,patch:lower.patch+1n};
        return compareVersion(actual,upper.major+"."+upper.minor+"."+upper.patch)<0;
      }
      if(validPartial(token)&&(/[xX*]/.test(token)||/^\d+(?:\.\d+)?$/.test(token))){
        if(version.prerelease!==null)return false;
        const parts=token.split(".");
        const values=[version.major,version.minor,version.patch];
        for(let index=0;index<parts.length;index++){
          if(parts[index]==="*"||/^[xX]$/.test(parts[index]))return true;
          if(BigInt(parts[index])!==values[index])return false;
        }
        return true;
      }
    }
    const comparisons=tokens.map(token=>{
      const match=token.match(/^(>=|<=|>|<|=)?(.+)$/);
      return {operator:match[1]??"=",bound:match[2]};
    });
    const prereleaseAllowed=comparisons.some(({bound})=>{
      const parsed=parseVersion(bound);
      return parsed?.prerelease!==null&&parsed?.major===version.major&&parsed?.minor===version.minor&&parsed?.patch===version.patch;
    });
    if(version.prerelease!==null&&!prereleaseAllowed)return false;
    return comparisons.every(({operator,bound})=>{
      const compared=compareVersion(actual,bound);
      if(operator===">=")return compared>=0;
      if(operator===">")return compared>0;
      if(operator==="<=")return compared<=0;
      if(operator==="<")return compared<0;
      return compared===0;
    });
  });
}
function assertVersion(value,label){
  if(!parseVersion(value))throw new Error(label+" must be an exact semantic version (for example 1.2.3)");
  return value;
}
const exists=async path=>{try{await access(path);return true;}catch{return false;}};
async function directoryIntegrity(root){
  const hash=createHash("sha256");
  async function visit(directory,prefix=""){
    const entries=(await readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name));
    for(const entry of entries){
      const absolute=join(directory,entry.name),relativePath=prefix?prefix+"/"+entry.name:entry.name,info=await lstat(absolute);
      if(info.isSymbolicLink())throw new Error("Package contains a symbolic link: "+relativePath);
      if(info.isDirectory())await visit(absolute,relativePath);
      else if(info.isFile()){
        hash.update(relativePath.replace(/\\/g,"/"));hash.update("\\0");
        hash.update(await readFile(absolute));hash.update("\\0");
      }
    }
  }
  await visit(root);return "sha256-"+hash.digest("hex");
}
const within=(root,path)=>{const rel=relative(resolve(root),resolve(path));return rel===""||(!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel));};
async function atomicWrite(path,content){
  const temp=path+".astra-tmp-"+randomUUID();
  try{await writeFile(temp,content);await rename(temp,path);}
  catch(error){await rm(temp,{force:true}).catch(()=>{});throw error;}
}
async function realContained(root,path,label){
  const [realRoot,realPath]=await Promise.all([realpath(root),realpath(path)]);
  if(!within(realRoot,realPath))throw new Error(label+" resolves outside its allowed directory");
  return realPath;
}
async function rejectSymlinks(root,prefix=""){
  const info=await lstat(root);if(info.isSymbolicLink())throw new Error("Package folders cannot be symlinks");
  if(!info.isDirectory())throw new Error("Package source must be a directory");
  for(const entry of await readdir(root,{withFileTypes:true})){
    const child=join(root,entry.name),relativePath=prefix?prefix+"/"+entry.name:entry.name,meta=await lstat(child);
    if(meta.isSymbolicLink())throw new Error("Package contains a symbolic link: "+relativePath);
    if(meta.isDirectory())await rejectSymlinks(child,relativePath);
    else if(!meta.isFile())throw new Error("Package contains an unsupported filesystem entry: "+relativePath);
  }
}
function safeRelative(value,label){
  if(typeof value!=="string"||!value||isAbsolute(value)||/^[A-Za-z]:/.test(value))throw new Error(label+" must be a relative path");
  const parts=value.replace(/\\/g,"/").split("/");
  if(parts.some(part=>!part||part==="."||part==="..")||value.includes("\0"))throw new Error(label+" contains an unsafe path segment");
  return value;
}
export class PackageManager {
  constructor(projectDir=process.cwd()){this.projectDir=resolve(projectDir);this.packagesDir=join(this.projectDir,"packages");this.manifestPath=join(this.projectDir,"astra.json");this.lockPath=join(this.projectDir,"astra.lock.json");}
  async assertProjectLayout(createPackages=false){
    const projectReal=await realpath(this.projectDir);
    if(createPackages)await mkdir(this.packagesDir,{recursive:true});
    let info;try{info=await lstat(this.packagesDir);}catch(error){if(error.code==="ENOENT"&&!createPackages)return null;throw error;}
    if(info.isSymbolicLink()||!info.isDirectory())throw new Error("The project packages directory must be a real directory, not a symlink");
    const packagesReal=await realpath(this.packagesDir);
    if(!within(projectReal,packagesReal)||packagesReal===projectReal)throw new Error("The packages directory resolves outside the project boundary");
    return packagesReal;
  }
  async transaction(operation){
    const tempRoot=await mkdtemp(join(this.projectDir,".astra-transaction-"));
    const backupPackages=join(tempRoot,"packages");
    try{
      const manifestExists=await exists(this.manifestPath),lockExists=await exists(this.lockPath);
      const manifest=manifestExists?await readFile(this.manifestPath):null;
      const lock=lockExists?await readFile(this.lockPath):null;
      if(await exists(this.packagesDir))await cp(this.packagesDir,backupPackages,{recursive:true});
      try{return await operation();}
      catch(error){
        try{
          await rm(this.packagesDir,{recursive:true,force:true});
          if(await exists(backupPackages))await rename(backupPackages,this.packagesDir);
          if(manifestExists)await atomicWrite(this.manifestPath,manifest);else await rm(this.manifestPath,{force:true});
          if(lockExists)await atomicWrite(this.lockPath,lock);else await rm(this.lockPath,{force:true});
        }catch(rollbackError){
          throw new AggregateError([error,rollbackError],"Package transaction failed and rollback was incomplete");
        }
        throw error;
      }
    }finally{await rm(tempRoot,{recursive:true,force:true});}
  }
  async hasManifest(){return exists(this.manifestPath);}
  async readManifest(){
    if(!await exists(this.manifestPath))return{name:"astra-app",version:"1.0.0",entry:"main.astra",dependencies:{}};
    let value;try{value=JSON.parse((await readFile(this.manifestPath,"utf8")).replace(/^\uFEFF/,""));}catch(error){throw new Error("Cannot read astra.json: "+error.message);}
    if(!value||typeof value!=="object"||Array.isArray(value)||!VALID.test(value.name)||typeof value.version!=="string"||typeof value.entry!=="string")throw new Error("Invalid astra.json manifest");
    assertVersion(value.version,"Project version");
    value.dependencies??={};
    if(!value.dependencies||typeof value.dependencies!=="object"||Array.isArray(value.dependencies))throw new Error("Manifest dependencies must be an object");
    safeRelative(value.entry,"Project entry");
    for(const [name,info] of Object.entries(value.dependencies)){
      if(!VALID.test(name)||!info||typeof info!=="object"||typeof info.version!=="string"||typeof info.path!=="string"||typeof info.entry!=="string")throw new Error("Invalid dependency entry: "+name);
      assertVersion(info.version,"Dependency "+name+" version");
      safeRelative(info.path,"Dependency path");safeRelative(info.entry,"Dependency entry");
      if(!within(this.projectDir,resolve(this.projectDir,info.path)))throw new Error("Dependency path escapes project: "+name);
    }
    return value;
  }
  async init(name="astra-app"){
    if(!VALID.test(name))throw new Error("Invalid package name");
    if(await exists(this.manifestPath))throw new Error("astra.json already exists");
    const manifest={name,version:"1.0.0",entry:"main.astra",dependencies:{}};
    return this.transaction(async()=>{
      await atomicWrite(this.manifestPath,JSON.stringify(manifest,null,2)+"\n");
      await this.writeLock(manifest);return manifest;
    });
  }
  async installTree(name,sourceDir,manifest,visiting,requestedVersion=null){
    if(!VALID.test(name))throw new Error("Invalid package name: "+name);
    if(visiting.has(name))throw new Error("Circular local package dependency: "+[...visiting,name].join(" -> "));
    const source=resolve(sourceDir);
    await rejectSymlinks(source);
    const packageFile=join(source,"astra-package.json");
    if(!await exists(packageFile))throw new Error("Local package must contain astra-package.json: "+name);
    let metadata;
    try{metadata=JSON.parse((await readFile(packageFile,"utf8")).replace(/^\uFEFF/,""));}
    catch(error){throw new Error("Invalid astra-package.json for "+name+": "+error.message);}
    if(metadata.name!==name||typeof metadata.version!=="string"||typeof metadata.entry!=="string")throw new Error("Package metadata name, version and entry are required: "+name);
    assertVersion(metadata.version,"Package "+name+" version");
    if(requestedVersion)assertVersionRange(requestedVersion,"Requested version for "+name);
    if(requestedVersion&&!satisfiesVersion(metadata.version,requestedVersion))throw new Error("Package "+name+" requires version "+requestedVersion+" but found "+metadata.version);
    safeRelative(metadata.entry,"Package entry");
    const entry=resolve(source,metadata.entry);
    if(!within(source,entry)||!await exists(entry)||(await lstat(entry)).isDirectory())throw new Error("Package entry must be an existing file inside the package directory: "+name);
    const dependencies=metadata.dependencies??{};
    if(!dependencies||typeof dependencies!=="object"||Array.isArray(dependencies))throw new Error("Package dependencies must be an object: "+name);
    const existing=manifest.dependencies[name];
    if(existing&&existing.version!==metadata.version)throw new Error("Conflicting versions for local package "+name);
    visiting.add(name);
    for(const [dependencyName,dependency] of Object.entries(dependencies)){
      if(!VALID.test(dependencyName)||!dependency||typeof dependency!=="object"||typeof dependency.path!=="string")throw new Error("Invalid package dependency: "+name+" -> "+dependencyName);
      safeRelative(dependency.path,"Package dependency path");
      if(dependency.version!==undefined)assertVersionRange(dependency.version,"Requested dependency "+dependencyName+" version");
      await this.installTree(dependencyName,resolve(source,dependency.path),manifest,visiting,dependency.version??null);
    }
    visiting.delete(name);
    if(existing){
      const installedRoot=resolve(this.projectDir,existing.path);
      await realContained(this.packagesDir,installedRoot,"Installed package "+name);
      if(!within(this.packagesDir,installedRoot)||!await exists(join(installedRoot,existing.entry)))throw new Error("Installed package is incomplete: "+name);
      await rejectSymlinks(installedRoot);
      if(await directoryIntegrity(source)!==await directoryIntegrity(installedRoot))throw new Error("Conflicting package contents for local package "+name+"@"+metadata.version);
      return existing;
    }
    const target=join(this.packagesDir,name);
    if(await exists(target))throw new Error("Package folder exists but is not registered: "+name);
    await mkdir(this.packagesDir,{recursive:true});
    await cp(source,target,{recursive:true,errorOnExist:true,force:false});
    manifest.dependencies[name]={version:metadata.version,path:"packages/"+name,entry:metadata.entry};
    return manifest.dependencies[name];
  }
  async add(name,sourceDir){
    if(!VALID.test(name))throw new Error("Invalid package name");
    if(await this.hasManifest())await this.install();
    const manifest=await this.readManifest(),source=resolve(this.projectDir,sourceDir),target=join(this.packagesDir,name);
    if(source===this.projectDir||within(source,target))throw new Error("Package source cannot be the project root or contain the install destination");
    await this.assertProjectLayout(true);
    return this.transaction(async()=>{
      await this.installTree(name,source,manifest,new Set());
      await atomicWrite(this.manifestPath,JSON.stringify(manifest,null,2)+"\n");
      await this.writeLock(manifest);
      return manifest.dependencies[name];
    });
  }
  async remove(name){
    if(!VALID.test(name))throw new Error("Invalid package name");
    await this.install();
    const manifest=await this.readManifest();if(!manifest.dependencies[name])throw new Error("Package is not installed: "+name);
    const dependents=[];
    for(const [installedName,info] of Object.entries(manifest.dependencies)){
      if(installedName===name)continue;
      const packageRoot=resolve(this.projectDir,info.path),metadataPath=join(packageRoot,"astra-package.json");
      if(!await exists(metadataPath))throw new Error("Installed package metadata is missing: "+installedName);
      let metadata;
      try{metadata=JSON.parse((await readFile(metadataPath,"utf8")).replace(/^\uFEFF/,""));}
      catch(error){throw new Error("Cannot inspect installed package "+installedName+": "+error.message);}
      const dependencies=metadata.dependencies??{};
      if(!dependencies||typeof dependencies!=="object"||Array.isArray(dependencies))throw new Error("Invalid installed dependency metadata: "+installedName);
      if(Object.hasOwn(dependencies,name))dependents.push(installedName);
    }
    if(dependents.length)throw new Error("Cannot remove package "+name+"; required by "+dependents.join(", "));
    await this.assertProjectLayout();
    return this.transaction(async()=>{
      await rm(join(this.packagesDir,name),{recursive:true,force:true});delete manifest.dependencies[name];
      await atomicWrite(this.manifestPath,JSON.stringify(manifest,null,2)+"\n");
      await this.writeLock(manifest);return manifest;
    });
  }
  async writeLock(manifest){
    await this.assertProjectLayout();
    if(!VALID.test(manifest.name))throw new Error("Invalid project package name");
    assertVersion(manifest.version,"Project version");
    const lock={lockVersion:2,project:{name:manifest.name,version:manifest.version},packages:{}};
    for(const [name,info] of Object.entries(manifest.dependencies??{})){
      if(!VALID.test(name))throw new Error("Invalid package name: "+name);
      assertVersion(info.version,"Dependency "+name+" version");
      safeRelative(info.path,"Dependency path");safeRelative(info.entry,"Dependency entry");
      const packageRoot=resolve(this.projectDir,info.path),entry=resolve(packageRoot,info.entry);
      if(!within(this.packagesDir,packageRoot)||!within(packageRoot,entry))throw new Error("Dependency path escapes packages directory: "+name);
      await realContained(this.packagesDir,packageRoot,"Dependency "+name);
      if(!await exists(entry)||(await lstat(entry)).isDirectory())throw new Error("Installed package entry is missing: "+name);
      await rejectSymlinks(packageRoot);
      lock.packages[name]={version:info.version,path:info.path,entry:info.entry,integrity:await directoryIntegrity(packageRoot)};
    }
    await atomicWrite(this.lockPath,JSON.stringify(lock,null,2)+"\n");return lock;
  }
  async install(){
    await this.assertProjectLayout();
    const manifest=await this.readManifest();
    if(await exists(this.lockPath)){
      let lock;
      try{lock=JSON.parse((await readFile(this.lockPath,"utf8")).replace(/^\uFEFF/,""));}
      catch(error){throw new Error("Cannot read astra.lock.json: "+error.message);}
      if(!lock||![1,2].includes(lock.lockVersion)||!lock.packages||typeof lock.packages!=="object"||Array.isArray(lock.packages))throw new Error("Invalid or unsupported astra.lock.json");
      if(lock.lockVersion===2){
        if(!lock.project||lock.project.name!==manifest.name||lock.project.version!==manifest.version)throw new Error("Project metadata does not match astra.lock.json");
        const declared=Object.keys(manifest.dependencies??{}).sort(),lockedNames=Object.keys(lock.packages).sort();
        if(declared.length!==lockedNames.length||declared.some((name,index)=>name!==lockedNames[index]))throw new Error("Lockfile dependency set does not match astra.json");
        const graph=new Map();
        for(const [name,info] of Object.entries(manifest.dependencies??{})){
          const locked=lock.packages[name];
          if(!locked)throw new Error("Package is missing from lockfile: "+name);
          if(locked.version!==info.version||locked.path!==info.path||locked.entry!==info.entry)throw new Error("Package metadata does not match lockfile: "+name);
          if(typeof locked.integrity!=="string"||!/^sha256-[a-f0-9]{64}$/.test(locked.integrity))throw new Error("Invalid package integrity in lockfile: "+name);
          const packageRoot=resolve(this.projectDir,info.path);
          if(!within(this.packagesDir,packageRoot))throw new Error("Dependency path escapes packages directory: "+name);
          await realContained(this.packagesDir,packageRoot,"Dependency "+name);
          if(!await exists(packageRoot))throw new Error("Missing local package "+name);
          await rejectSymlinks(packageRoot);
          const packageManifestPath=join(packageRoot,"astra-package.json");
          if(!await exists(packageManifestPath))throw new Error("Installed package metadata is missing: "+name);
          let metadata;
          try{metadata=JSON.parse((await readFile(packageManifestPath,"utf8")).replace(/^\uFEFF/,""));}
          catch(error){throw new Error("Cannot read installed package metadata for "+name+": "+error.message);}
          if(metadata.name!==name||metadata.version!==info.version||metadata.entry!==info.entry)throw new Error("Installed package metadata does not match manifest: "+name);
          assertVersion(metadata.version,"Installed package "+name+" version");
          const packageDependencies=metadata.dependencies??{};
          if(!packageDependencies||typeof packageDependencies!=="object"||Array.isArray(packageDependencies))throw new Error("Invalid installed dependency metadata: "+name);
          const edges=[];
          for(const [dependencyName,dependency] of Object.entries(packageDependencies)){
            const installed=manifest.dependencies[dependencyName];
            if(!VALID.test(dependencyName)||!dependency||typeof dependency!=="object"||typeof dependency.path!=="string")throw new Error("Invalid dependency metadata: "+name+" -> "+dependencyName);
            if(!installed)throw new Error("Unresolved dependency "+dependencyName+" required by "+name);
            if(dependency.version){
              assertVersionRange(dependency.version,"Required dependency "+dependencyName+" version");
              if(!satisfiesVersion(installed.version,dependency.version))throw new Error("Dependency version mismatch: "+name+" requires "+dependencyName+"@"+dependency.version+" but manifest pins "+installed.version);
            }
            edges.push(dependencyName);
          }
          graph.set(name,edges);
          const actual=await directoryIntegrity(packageRoot);
          if(locked.integrity!==actual)throw new Error("Package integrity check failed: "+name);
        }
        const visiting=new Set(),visited=new Set();
        const visit=name=>{
          if(visiting.has(name))throw new Error("Circular installed package dependency: "+[...visiting,name].join(" -> "));
          if(visited.has(name))return;
          visiting.add(name);
          for(const dependencyName of graph.get(name)??[])visit(dependencyName);
          visiting.delete(name);visited.add(name);
        };
        for(const name of graph.keys())visit(name);
      }
    }
    for(const [name,info] of Object.entries(manifest.dependencies??{})){
      const packageRoot=resolve(this.projectDir,info.path),entry=resolve(packageRoot,info.entry);
      if(!within(this.packagesDir,packageRoot)||!within(packageRoot,entry))throw new Error("Dependency path escapes packages directory: "+name);
      await realContained(this.packagesDir,packageRoot,"Dependency "+name);
      if(!await exists(entry))throw new Error("Missing local package "+name+". Run astra pkg add "+name+" <folder>.");
      await rejectSymlinks(packageRoot);
    }
    return this.writeLock(manifest);
  }
}
