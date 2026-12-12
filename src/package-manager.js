import { readFile, writeFile, mkdir, cp, rm, access } from "node:fs/promises";
import { resolve, join, basename } from "node:path";

const VALID=/^[a-z][a-z0-9_-]{0,39}$/;
async function exists(path){try{await access(path);return true;}catch{return false;}}
export class PackageManager {
  constructor(projectDir=process.cwd()){this.projectDir=resolve(projectDir);this.manifestPath=join(this.projectDir,"astra.json");this.lockPath=join(this.projectDir,"astra.lock.json");}
  async readManifest(){
    if(!await exists(this.manifestPath))return{name:"astra-app",version:"1.0.0",entry:"main.astra",dependencies:{}};
    const value=JSON.parse(await readFile(this.manifestPath,"utf8"));
    if(!value||typeof value!=="object"||!value.name||!value.version||!value.entry)throw new Error("Invalid astra.json manifest");
    value.dependencies??={};return value;
  }
  async init(name="astra-app"){
    if(!VALID.test(name))throw new Error("Invalid package name");
    if(await exists(this.manifestPath))throw new Error("astra.json already exists");
    const manifest={name,version:"1.0.0",entry:"main.astra",dependencies:{}};
    await writeFile(this.manifestPath,JSON.stringify(manifest,null,2)+"\n","utf8");
    return manifest;
  }
  async add(name,sourceDir){
    if(!VALID.test(name))throw new Error("Invalid package name");
    const manifest=await this.readManifest(),source=resolve(this.projectDir,sourceDir),target=join(this.projectDir,"packages",name);
    if(await exists(target))throw new Error("Package already installed: "+name);
    const packageFile=join(source,"astra-package.json");
    if(!await exists(packageFile))throw new Error("Local package must contain astra-package.json");
    const metadata=JSON.parse(await readFile(packageFile,"utf8"));
    if(metadata.name!==name||typeof metadata.version!=="string"||typeof metadata.entry!=="string")throw new Error("Package metadata name, version and entry are required");
    const entry=resolve(source,metadata.entry);if(!entry.startsWith(source+ (process.platform==="win32"?"\\":"/"))||!await exists(entry))throw new Error("Package entry must be an existing file inside the package directory");
    await mkdir(join(this.projectDir,"packages"),{recursive:true});await cp(source,target,{recursive:true,filter:(s)=>!s.includes("node_modules")&&!s.includes(".git")});
    manifest.dependencies[name]={version:metadata.version,path:"packages/"+name,entry:metadata.entry};
    await writeFile(this.manifestPath,JSON.stringify(manifest,null,2)+"\n","utf8");
    await this.writeLock(manifest);return manifest.dependencies[name];
  }
  async remove(name){
    const manifest=await this.readManifest();if(!manifest.dependencies[name])throw new Error("Package is not installed: "+name);
    await rm(join(this.projectDir,"packages",name),{recursive:true,force:true});delete manifest.dependencies[name];
    await writeFile(this.manifestPath,JSON.stringify(manifest,null,2)+"\n","utf8");await this.writeLock(manifest);return manifest;
  }
  async writeLock(manifest){
    const lock={lockVersion:1,project:{name:manifest.name,version:manifest.version},packages:{}};
    for(const [name,info] of Object.entries(manifest.dependencies??{})){
      const entry=join(this.projectDir,info.path,info.entry);
      if(!await exists(entry))throw new Error("Installed package entry is missing: "+name);
      lock.packages[name]={version:info.version,path:info.path,entry:info.entry};
    }
    await writeFile(this.lockPath,JSON.stringify(lock,null,2)+"\n","utf8");return lock;
  }
  async install(){
    const manifest=await this.readManifest();
    for(const [name,info] of Object.entries(manifest.dependencies??{})){
      const entry=join(this.projectDir,info.path,info.entry);
      if(!await exists(entry))throw new Error("Missing local package "+name+". Run astra pkg add "+name+" <folder>.");
    }
    return this.writeLock(manifest);
  }
}
