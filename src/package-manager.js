import { readFile, writeFile, mkdir, cp, rm, access, readdir, lstat } from "node:fs/promises";
import { resolve, join, relative, isAbsolute, sep } from "node:path";

const VALID=/^[a-z][a-z0-9_-]{0,39}$/;
const exists=async path=>{try{await access(path);return true;}catch{return false;}};
const within=(root,path)=>{const rel=relative(resolve(root),resolve(path));return rel===""||(!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel));};
async function rejectSymlinks(root){
  const info=await lstat(root);if(info.isSymbolicLink())throw new Error("Package folders cannot be symlinks");
  if(!info.isDirectory())throw new Error("Package source must be a directory");
  for(const entry of await readdir(root,{withFileTypes:true})){
    const child=join(root,entry.name),meta=await lstat(child);
    if(meta.isSymbolicLink())throw new Error("Package contains a symbolic link: "+entry.name);
    if(meta.isDirectory())await rejectSymlinks(child);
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
  async hasManifest(){return exists(this.manifestPath);}
  async readManifest(){
    if(!await exists(this.manifestPath))return{name:"astra-app",version:"1.0.0",entry:"main.astra",dependencies:{}};
    let value;try{value=JSON.parse(await readFile(this.manifestPath,"utf8"));}catch(error){throw new Error("Cannot read astra.json: "+error.message);}
    if(!value||typeof value!=="object"||Array.isArray(value)||typeof value.name!=="string"||typeof value.version!=="string"||typeof value.entry!=="string")throw new Error("Invalid astra.json manifest");
    value.dependencies??={};
    if(!value.dependencies||typeof value.dependencies!=="object"||Array.isArray(value.dependencies))throw new Error("Manifest dependencies must be an object");
    safeRelative(value.entry,"Project entry");
    for(const [name,info] of Object.entries(value.dependencies)){
      if(!VALID.test(name)||!info||typeof info!=="object"||typeof info.version!=="string"||typeof info.path!=="string"||typeof info.entry!=="string")throw new Error("Invalid dependency entry: "+name);
      safeRelative(info.path,"Dependency path");safeRelative(info.entry,"Dependency entry");
      if(!within(this.projectDir,resolve(this.projectDir,info.path)))throw new Error("Dependency path escapes project: "+name);
    }
    return value;
  }
  async init(name="astra-app"){
    if(!VALID.test(name))throw new Error("Invalid package name");
    if(await exists(this.manifestPath))throw new Error("astra.json already exists");
    const manifest={name,version:"1.0.0",entry:"main.astra",dependencies:{}};
    await writeFile(this.manifestPath,JSON.stringify(manifest,null,2)+"\n","utf8");await this.writeLock(manifest);return manifest;
  }
  async add(name,sourceDir){
    if(!VALID.test(name))throw new Error("Invalid package name");
    const manifest=await this.readManifest(),source=resolve(this.projectDir,sourceDir),target=join(this.packagesDir,name);
    if(source===this.projectDir||within(source,target))throw new Error("Package source cannot be the project root or contain the install destination");
    if(await exists(target))throw new Error("Package already installed: "+name);
    await rejectSymlinks(source);
    const packageFile=join(source,"astra-package.json");
    if(!await exists(packageFile))throw new Error("Local package must contain astra-package.json");
    let metadata;try{metadata=JSON.parse(await readFile(packageFile,"utf8"));}catch(error){throw new Error("Invalid astra-package.json: "+error.message);}
    if(metadata.name!==name||typeof metadata.version!=="string"||typeof metadata.entry!=="string")throw new Error("Package metadata name, version and entry are required");
    safeRelative(metadata.entry,"Package entry");
    const entry=resolve(source,metadata.entry);
    if(!within(source,entry)||!await exists(entry)||(await lstat(entry)).isDirectory())throw new Error("Package entry must be an existing file inside the package directory");
    await mkdir(this.packagesDir,{recursive:true});await cp(source,target,{recursive:true,errorOnExist:true,force:false});
    manifest.dependencies[name]={version:metadata.version,path:"packages/"+name,entry:metadata.entry};
    await writeFile(this.manifestPath,JSON.stringify(manifest,null,2)+"\n","utf8");await this.writeLock(manifest);
    return manifest.dependencies[name];
  }
  async remove(name){
    if(!VALID.test(name))throw new Error("Invalid package name");
    const manifest=await this.readManifest();if(!manifest.dependencies[name])throw new Error("Package is not installed: "+name);
    await rm(join(this.packagesDir,name),{recursive:true,force:true});delete manifest.dependencies[name];
    await writeFile(this.manifestPath,JSON.stringify(manifest,null,2)+"\n","utf8");await this.writeLock(manifest);return manifest;
  }
  async writeLock(manifest){
    const lock={lockVersion:1,project:{name:manifest.name,version:manifest.version},packages:{}};
    for(const [name,info] of Object.entries(manifest.dependencies??{})){
      if(!VALID.test(name))throw new Error("Invalid package name: "+name);
      safeRelative(info.path,"Dependency path");safeRelative(info.entry,"Dependency entry");
      const packageRoot=resolve(this.projectDir,info.path),entry=resolve(packageRoot,info.entry);
      if(!within(this.packagesDir,packageRoot)||!within(packageRoot,entry))throw new Error("Dependency path escapes packages directory: "+name);
      if(!await exists(entry)||(await lstat(entry)).isDirectory())throw new Error("Installed package entry is missing: "+name);
      lock.packages[name]={version:info.version,path:info.path,entry:info.entry};
    }
    await writeFile(this.lockPath,JSON.stringify(lock,null,2)+"\n","utf8");return lock;
  }
  async install(){
    const manifest=await this.readManifest();
    for(const [name,info] of Object.entries(manifest.dependencies??{})){
      const packageRoot=resolve(this.projectDir,info.path),entry=resolve(packageRoot,info.entry);
      if(!within(this.packagesDir,packageRoot)||!within(packageRoot,entry))throw new Error("Dependency path escapes packages directory: "+name);
      if(!await exists(entry))throw new Error("Missing local package "+name+". Run astra pkg add "+name+" <folder>.");
      await rejectSymlinks(packageRoot);
    }
    return this.writeLock(manifest);
  }
}
