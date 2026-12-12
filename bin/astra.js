#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { TypeChecker } from "../src/typechecker.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";
import { PackageManager } from "../src/package-manager.js";

const VERSION="1.0.0";
const HELP=`ASTRA ${VERSION} - interpreted language and stack VM

Usage:
  astra run <file.astra>       Execute with the interpreter
  astra check <file.astra>     Parse and perform static checks
  astra compile <file.astra>   Compile supported syntax to JSON bytecode
  astra vm <file.astra>        Compile and execute using the stack VM
  astra debug <file.astra>     Step through interpreter execution
  astra pkg init [name]        Create astra.json
  astra pkg add <name> <dir>   Install a local ASTRA package
  astra pkg install            Verify dependencies and write lockfile
  astra pkg remove <name>      Remove a local package
  astra --version              Show version
  astra --help                 Show this help

VM note: classes, functions, modules, exceptions and async are currently
interpreter-only. The VM reports an error rather than silently falling back.
`;
async function load(file){
  const absolute=resolve(file),source=await readFile(absolute,"utf8");
  return{absolute,program:new Parser(new Lexer(source).scan()).parse()};
}
async function debugProgram(program,baseDir){
  const rl=createInterface({input:stdin,output:stdout});
  let paused=true,quit=false;
  try{
    const interpreter=new Interpreter(value=>console.log(" output:",value),{
      baseDir,
      debugger:async event=>{
        if(quit)throw new Error("Debug session terminated");
        if(!paused)return;
        const answer=await rl.question(`[step ${event.step}] ${event.node} (Enter=next, c=continue, q=quit) `);
        if(answer.trim().toLowerCase()==="c")paused=false;
        if(answer.trim().toLowerCase()==="q"){quit=true;throw new Error("Debug session terminated");}
      }
    });
    await interpreter.run(program);
    console.log("Debug session finished.");
  }finally{rl.close();}
}
async function packageCommand(args){
  const [action,...rest]=args,pm=new PackageManager(process.cwd());
  if(action==="init"){const manifest=await pm.init(rest[0]??"astra-app");console.log("Created astra.json for",manifest.name);return;}
  if(action==="add"){if(rest.length!==2)throw new Error("Usage: astra pkg add <name> <local-folder>");const result=await pm.add(rest[0],rest[1]);console.log("Installed",rest[0],result.version);return;}
  if(action==="install"){const lock=await pm.install();console.log("Verified",Object.keys(lock.packages).length,"local package(s)");return;}
  if(action==="remove"){if(!rest[0])throw new Error("Usage: astra pkg remove <name>");await pm.remove(rest[0]);console.log("Removed",rest[0]);return;}
  throw new Error("Unknown pkg command. Use init, add, install, or remove.");
}
async function main(){
  const args=process.argv.slice(2),command=args.shift();
  if(command==="--version"||command==="-v"){console.log("ASTRA "+VERSION);return;}
  if(command==="--help"||command==="-h"||!command){console.log(HELP);return;}
  if(command==="pkg"){await packageCommand(args);return;}
  const file=args[0];
  if(!["run","check","compile","vm","debug"].includes(command)||!file){console.error(HELP);process.exitCode=1;return;}
  const {absolute,program}=await load(file);
  if(command==="check"){
    const report=new TypeChecker().check(program);
    console.log("Syntax and types OK:",file,"("+report.checked+" top-level statements)");
    return;
  }
  if(command==="compile"){
    const bytecode=new BytecodeCompiler().compile(program);
    const destination=resolve(args[1]??file.replace(/\.astra$/i,".ab.json"));
    await writeFile(destination,JSON.stringify({format:"ASTRA-BYTECODE",version:1,source:file,instructions:bytecode},null,2)+"\n","utf8");
    console.log("Compiled",bytecode.length,"instructions to",destination);
    return;
  }
  if(command==="vm"){
    const code=new BytecodeCompiler().compile(program);
    const result=new VirtualMachine(console.log).run(code);
    console.log("VM finished in",result.steps,"steps");
    return;
  }
  if(command==="debug"){await debugProgram(program,dirname(absolute));return;}
  await new Interpreter(console.log,{baseDir:dirname(absolute)}).run(program);
}
main().catch(error=>{console.error("ASTRA error:",error.message);process.exitCode=1;});
