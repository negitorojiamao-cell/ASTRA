#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { TypeChecker } from "../src/typechecker.js";
import { BytecodeCompiler, VirtualMachine, validateBytecode } from "../src/bytecode.js";
import { PackageManager } from "../src/package-manager.js";
import { formatSource } from "../src/formatter.js";
import { startLanguageServer } from "../src/lsp.js";
import { optimizeBytecode } from "../src/optimizer.js";

const VERSION="1.0.0";
const HELP=`ASTRA ${VERSION} - interpreted language with a bytecode VM

Usage:
  astra run <file.astra>       Execute with the interpreter
  astra check <file.astra>     Parse and perform static checks
  astra compile <file.astra> [--optimize] Compile VM-supported syntax to JSON bytecode
  astra vm <file.astra> [--optimize] Compile and execute using the stack VM
  astra vm-file <file.ab.json> Execute a validated bytecode file
  astra debug <file.astra>     Interactive debugger (conditional breakpoints, expression evaluation, step, watch, stack)
  astra lsp                    Start the Language Server Protocol server
  astra test <file.astra>      Run top-level test_<name> functions
  astra format <file.astra>    Normalize two-space block indentation
    --write                    Rewrite the source file
    --check                    Fail if formatting changes are needed
  astra pkg init [name]        Create astra.json
  astra pkg add <name> <dir>   Install a local ASTRA package
  astra pkg install            Verify dependencies and write lockfile
  astra pkg remove <name>      Remove a local package
  astra --version              Show version
  astra --help                 Show this help

The VM supports values, maps, constants, expressions, branches, loops, functions, recursion, closures, classes, file modules, try/catch/finally, async functions, await, defaults and standard modules including std/async.
Use runAsync() for asynchronous bytecode. The CLI uses asynchronous VM execution for vm and vm-file automatically.
`;
function fileDiagnostic(error,file){
  const message=String(error.message??error);
  const location=error.location;
  if(location&&Number.isInteger(location.line)&&location.line>0){
    const column=Number.isInteger(location.column)&&location.column>0?location.column:null;
    error.message=(location.file??file)+(column?":"+location.line+":"+column:":"+location.line)+": "+message;
    return error;
  }
  const sourceLocation=message.match(/ASTRA (\d+):(\d+):\s*/);
  if(sourceLocation){
    error.message=file+":"+sourceLocation[1]+":"+sourceLocation[2]+": "+message.replace(/^ASTRA \d+:\d+:\s*/,"");
    return error;
  }
  if(Array.isArray(error.diagnostics)){
    const entries=error.diagnostics.map(item=>{
      const match=String(item).match(/^line (\d+)(?:, column (\d+))?:\s*(.*)$/);
      return match?file+":"+match[1]+":"+(match[2]??"1")+": "+match[3]:file+": "+item;
    });
    error.message="Static type check failed"+(entries.length?"\n"+entries.join("\n"):"");
    return error;
  }
  if(message.includes(file+":"))return error;
  error.message=file+": "+message;
  return error;
}
async function load(file){
  const absolute=resolve(file);
  try{
    const source=await readFile(absolute,"utf8");
    return{absolute,program:new Parser(new Lexer(source).scan()).parse()};
  }catch(error){throw fileDiagnostic(error,absolute);}
}
async function projectContext(sourceDir){
  let cursor=resolve(sourceDir);
  while(true){
    const pm=new PackageManager(cursor);
    try{
      const manifest=await pm.readManifest();
      if(await pm.hasManifest()){
        await pm.install();
        return{projectDir:cursor,dependencies:manifest.dependencies??{}};
      }
    }catch(error){throw fileDiagnostic(new Error("Project dependency validation failed: "+error.message),join(cursor,"astra.json"));}
    const parent=dirname(cursor);
    if(parent===cursor)break;
    cursor=parent;
  }
  return{projectDir:resolve(sourceDir),dependencies:{}};
}
async function debugProgram(program,context){
  const rl=createInterface({input:stdin,output:stdout});
  let mode="step",quit=false,overDepth=0,overStep=0,lastBreakpointLine=null;
  const breakpoints=new Map(),watches=new Set();
  const shown=value=>{
    if(value?.kind==="user-function")return "<function "+(value.declaration?.name??"anonymous")+">";
    if(Array.isArray(value))return "<array "+value.length+">";
    if(value instanceof Map)return "<map "+value.size+">";
    if(value?.kind==="instance")return "<instance "+value.klass.name+">";
    if(value?.kind==="task")return "<task>";
    if(typeof value==="string")return JSON.stringify(value);
    return String(value);
  };
  const variables=runtime=>{
    const result=new Map(),seen=new Set();let scope=runtime.env;
    while(scope){
      for(const [name,value] of scope.values??[]){if(seen.has(name))continue;seen.add(name);result.set(name,value);}
      scope=scope.parent;
    }
    return result;
  };
  const parseExpression=source=>{
    const body=new Parser(new Lexer("speak "+source).scan()).parse().body;
    if(body.length!==1||body[0].type!=="Speak")throw new Error("Expected one expression");
    return body[0].value;
  };
  const evaluate=async(source,runtime)=>{
    const ast=parseExpression(source),previous=runtime.suppressDebugger;
    runtime.suppressDebugger=true;
    try{return await runtime.evaluate(ast);}finally{runtime.suppressDebugger=previous;}
  };
  const interpreter=new Interpreter(value=>console.log(" output:",value),{
    ...context,
    debugger:async(event,runtime)=>{
      if(quit)throw new Error("Debug session terminated");
      if(Number.isInteger(event.line)&&event.line!==lastBreakpointLine)lastBreakpointLine=null;
      let breakpoint=false;
      const entry=Number.isInteger(event.line)?breakpoints.get(event.line):null;
      if(entry&&event.line!==lastBreakpointLine){
        if(entry.condition){
          try{breakpoint=Boolean(await evaluate(entry.condition,runtime));}
          catch(error){console.log(" Breakpoint condition error:",error.message);breakpoint=true;}
        }else breakpoint=true;
        if(breakpoint)lastBreakpointLine=event.line;
      }
      const shouldPause=mode==="step"||(mode==="over"&&event.step>overStep&&event.nodeDepth<=overDepth)||breakpoint;
      if(!shouldPause)return;
      mode="pause";
      let values=variables(runtime);
      for(const name of watches)console.log(" watch:",name,"=",values.has(name)?shown(values.get(name)):"<not in scope>");
      while(true){
        const position=event.line?(" "+event.line+":"+event.column):"";
        const reason=breakpoint?" breakpoint":"";
        const prompt="["+event.step+"] "+event.node+position+reason+" (s=step, n=over, b <line> [if expr], bl, c=continue, v=vars, p <expr>, w <name>, stack, q)\n";
        const answer=(await rl.question(prompt)).trim();
        if(answer===""||answer==="s"||answer==="i"){mode="step";return;}
        if(answer==="n"){mode="over";overDepth=event.nodeDepth;overStep=event.step;return;}
        if(answer==="c"){mode="continue";return;}
        if(answer==="q"){quit=true;throw new Error("Debug session terminated");}
        if(answer==="v"||answer==="vars"){
          values=variables(runtime);
          console.log(values.size?[...values].map(([name,value])=>name+" = "+shown(value)).join("\n"):"(no variables in scope)");
          continue;
        }
        if(answer==="stack"){
          const frames=runtime.callStack??[];
          console.log(frames.length?frames.map((frame,index)=>"#"+index+" "+frame.name+" (called at "+(frame.callSite?.line??"?")+":"+(frame.callSite?.column??"?")+")").reverse().join("\n"):"(top-level)");
          continue;
        }
        if(answer==="bl"||answer==="breakpoints"){
          console.log(breakpoints.size?[...breakpoints].sort((a,b)=>a[0]-b[0]).map(([line,item])=>line+(item.condition?" if "+item.condition:"")).join("\n"):"No breakpoints.");
          continue;
        }
        const breakpointCommand=answer.match(/^b(?:reak)?\s+(\d+)(?:\s+if\s+(.+))?$/i);
        if(breakpointCommand){
          const line=Number(breakpointCommand[1]),condition=breakpointCommand[2]?.trim()??null;
          if(!Number.isSafeInteger(line)||line<1){console.log("Breakpoint line must be a positive integer.");continue;}
          if(condition){try{parseExpression(condition);}catch(error){console.log("Invalid breakpoint condition:",error.message);continue;}}
          if(breakpoints.has(line)&&!condition){breakpoints.delete(line);console.log("Removed breakpoint at line "+line);}
          else{breakpoints.set(line,{condition});console.log("Added breakpoint at line "+line+(condition?" if "+condition:""));}
          continue;
        }
        const watchCommand=answer.match(/^w(?:atch)?\s+([A-Za-z_][A-Za-z0-9_]*)$/i);
        if(watchCommand){
          const name=watchCommand[1];
          if(watches.has(name)){watches.delete(name);console.log("Removed watch: "+name);}
          else{watches.add(name);console.log("Watching: "+name);values=variables(runtime);console.log(" watch:",name,"=",values.has(name)?shown(values.get(name)):"<not in scope>");}
          continue;
        }
        if(answer==="w"||answer==="watch"){console.log(watches.size?"Watching: "+[...watches].join(", "):"No watched variables.");continue;}
        const printCommand=answer.match(/^(?:p|print|eval)\s+(.+)$/i);
        if(printCommand){
          try{console.log(" =",shown(await evaluate(printCommand[1],runtime)));}
          catch(error){console.log(" Evaluation error:",error.message);}
          continue;
        }
        if(answer==="b"||answer==="break"){console.log("Usage: b <line> [if <expression>]");continue;}
        if(answer==="help"||answer==="h"){
          console.log("s/Enter step into, n step over, b <line> [if expr] toggle/set breakpoint, bl list breakpoints, c continue, v variables, p <expr> evaluate expression, w <name> watch, stack call stack, q quit.");
          continue;
        }
        console.log("Unknown debugger command. Enter help for commands.");
      }
    }
  });
  try{await interpreter.run(program);console.log("Debug session finished.");}
  finally{rl.close();}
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
  if(command==="lsp"){startLanguageServer();return;}
  if(command==="pkg"){try{await packageCommand(args);}catch(error){throw fileDiagnostic(error,resolve("astra.json"));}return;}
  const file=args[0];
  if(!["run","check","compile","vm","vm-file","debug","format","test"].includes(command)||!file){console.error(HELP);process.exitCode=1;return;}
  if(command==="format"){
    const absolute=resolve(file);
    try{
      const source=await readFile(absolute,"utf8"),formatted=formatSource(source);
      if(args.includes("--check")){
        const normalized=source.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
        if(formatted!==normalized)throw new Error("Source is not formatted; run astra format "+file+" --write");
        console.log("Formatting OK:",file);
      }else if(args.includes("--write")){
        await writeFile(absolute,formatted,"utf8");
        console.log("Formatted",file);
      }else stdout.write(formatted);
    }catch(error){throw fileDiagnostic(error,absolute);}
    return;
  }
  if(command==="vm-file"){
    const absolute=resolve(file);
    try{
      const payload=JSON.parse((await readFile(absolute,"utf8")).replace(/^\uFEFF/,""));
      if(payload?.format!=="ASTRA-BYTECODE"||payload?.version!==1)throw new Error("Unsupported ASTRA bytecode file format");
      validateBytecode(payload.instructions);
      const context=await projectContext(dirname(absolute));
      const result=await new VirtualMachine(console.log,{...context,baseDir:dirname(absolute)}).runAsync(payload.instructions);
      console.log("VM finished in",result.steps,"steps");
    }catch(error){throw fileDiagnostic(error,absolute);}
    return;
  }
  const {absolute,program}=await load(file);
  if(command==="test"){
    const context=await projectContext(dirname(absolute));
    try{new TypeChecker().check(program);}catch(error){throw fileDiagnostic(error,absolute);}
    const interpreter=new Interpreter(()=>{},{...context,baseDir:dirname(absolute),sourceFile:absolute});
    await interpreter.run(program);
    const cases=[...interpreter.env.values.entries()]
      .filter(([name,fn])=>/^test_[A-Za-z0-9_]+$/.test(name)&&fn?.kind==="user-function")
      .sort(([left],[right])=>left.localeCompare(right));
    if(!cases.length){
      console.error("No test functions found. Add top-level functions named test_<name>().");
      process.exitCode=1;
      return;
    }
    let passed=0,failed=0;
    for(const [name,fn] of cases){
      try{
        const result=await interpreter.callUser(fn,[]);
        if(result?.kind==="task")await result.promise;
        console.log("PASS",name);
        passed++;
      }catch(error){
        console.error("FAIL",name+": "+String(error?.message??error));
        failed++;
      }
    }
    console.log("Tests: "+cases.length+" | passed: "+passed+" | failed: "+failed);
    if(failed)process.exitCode=1;
    return;
  }
  if(command==="check"){
    let report;
    try{report=new TypeChecker().check(program);}catch(error){throw fileDiagnostic(error,absolute);}
    console.log("Syntax and types OK:",file,"("+report.checked+" top-level statements)");
    return;
  }
  if(command==="compile"){
    try{
      let bytecode=new BytecodeCompiler({filePath:absolute}).compile(program);
      new TypeChecker().check(program);
      const optimized=args.includes("--optimize");
      if(optimized)bytecode=optimizeBytecode(bytecode);
      const output=args.slice(1).find(value=>!value.startsWith("--"));
      const destination=resolve(output??file.replace(/\.astra$/i,".ab.json"));
      await writeFile(destination,JSON.stringify({format:"ASTRA-BYTECODE",version:1,source:file,instructions:bytecode},null,2)+"\n","utf8");
      console.log("Compiled",bytecode.length,"instructions"+(optimized?" (optimized)":"")+" to",destination);
    }catch(error){throw fileDiagnostic(error,absolute);}
    return;
  }
  if(command==="vm"){
    const context=await projectContext(dirname(absolute));
    try{
      let code=new BytecodeCompiler({filePath:absolute}).compile(program);
      new TypeChecker().check(program);
      const optimized=args.includes("--optimize");
      if(optimized)code=optimizeBytecode(code);
      const result=await new VirtualMachine(console.log,{...context,baseDir:dirname(absolute)}).runAsync(code);
      console.log("VM finished in",result.steps,"steps"+(optimized?" (optimized)":""));
    }catch(error){throw fileDiagnostic(error,absolute);}
    return;
  }
  const context=await projectContext(dirname(absolute));
  if(command==="debug"){await debugProgram(program,{...context,baseDir:dirname(absolute),sourceFile:absolute});return;}
  await new Interpreter(console.log,{...context,baseDir:dirname(absolute),sourceFile:absolute}).run(program);
}
main().catch(error=>{console.error("ASTRA error:",error.message);process.exitCode=1;});
