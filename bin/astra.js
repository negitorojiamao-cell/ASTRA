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
import { DebugSession } from "../src/debugger-session.js";
import { DebugAdapter } from "../src/debugger-adapter.js";

const VERSION="2.12.18";
const HELP=`ASTRA ${VERSION} - interpreted language with a bytecode VM

Usage:
  astra run <file.astra>       Execute with the interpreter
  astra check <file.astra>     Parse and perform static checks
  astra compile <file.astra> [--optimize] Compile VM-supported syntax to JSON bytecode
  astra vm <file.astra> [--optimize] [--debug] Compile and execute using the stack VM
  astra vm-file <file.ab.json> [--debug] Execute a validated bytecode file
  astra debug <file.astra> [--vm] Interactive ADP debugger (interpreter by default, VM with --vm)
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
async function waitForDebugStop(session,isExecutionDone){
  while(true){
    const state=session.getState();
    if(state.status==="paused"||state.status==="terminated"||isExecutionDone())return state;
    await new Promise(resolve=>setImmediate(resolve));
  }
}
function debuggerValuePreview(value){
  if(value?.kind==="user-function"||value?.kind==="bytecode-function")return "<function "+(value.declaration?.name??value.name??"anonymous")+">";
  if(Array.isArray(value))return "<array "+value.length+">";
  if(value instanceof Map)return "<map "+value.size+">";
  if(value?.kind==="instance"||value?.kind==="bytecode-instance")return "<instance "+(value.klass?.name??"unknown")+">";
  if(value?.kind==="task"||value?.kind==="bytecode-task")return "<task>";
  if(typeof value==="string")return JSON.stringify(value);
  if(typeof value==="function")return "<native function>";
  return String(value);
}
function debuggerExpression(source){
  const body=new Parser(new Lexer("speak "+source).scan()).parse().body;
  if(body.length!==1||body[0].type!=="Speak")throw new Error("Expected one expression");
  return body[0].value;
}
async function debugProgram(program,context,options={}){
  const sourceFile=context.sourceFile,engine=options.engine??"interpreter",controller=new AbortController();
  const session=new DebugSession({sourceFile,initialMode:"stepInto"});
  let runtime,execution;
  if(engine==="vm"){
    const code=options.bytecode??new BytecodeCompiler({filePath:sourceFile}).compile(program);
    if(!options.typeChecked)new TypeChecker().check(program);
    runtime=new VirtualMachine(value=>console.log(" output:",value),{...context,sourceFile,debuggerSession:session,signal:controller.signal});
    execution=runtime.runAsync(code);
  }else{
    runtime=new Interpreter(value=>console.log(" output:",value),{...context,sourceFile,debuggerSession:session,signal:controller.signal});
    execution=runtime.run(program);
  }
  let executionDone=false,executionError=null,terminatedByUser=false;
  const executionCompletion=execution.then(()=>{executionDone=true;},error=>{executionError=error;executionDone=true;});
  const adapter=new DebugAdapter(session,{sourceFile,evaluate:async expression=>({valuePreview:debuggerValuePreview(await runtime.evaluateDebugExpression(expression))})});
  let requestId=0;
  const request=async(command,args={})=>adapter.request({type:"request",id:++requestId,command,arguments:args});
  const rl=createInterface({input:stdin,output:stdout}),watches=new Set();
  const currentVariables=state=>{
    const frame=state.stack[state.stack.length-1],values=new Map();
    for(const scope of frame?.scopes??[])for(const variable of scope.variables??[])values.set(variable.name,variable);
    return values;
  };
  const printWatches=state=>{
    const values=currentVariables(state);
    for(const name of watches){const variable=values.get(name);console.log(" watch:",name,"=",variable?.valuePreview??"<not in scope>");}
  };
  const printStack=state=>{
    const frames=[...state.stack].reverse();
    console.log(frames.length?frames.map((frame,index)=>"#"+index+" "+frame.name+" (at "+(frame.location?.line??"?")+":"+(frame.location?.column??"?")+")").join("\n"):"(top-level)");
  };
  const printVariables=state=>{
    const frames=[...state.stack].reverse();
    if(!frames.length){console.log("(no variables in scope)");return;}
    for(const frame of frames){
      console.log(frame.name+":");const seen=new Set();
      for(const scope of [...frame.scopes].reverse())for(const variable of scope.variables){
        if(seen.has(variable.name))continue;seen.add(variable.name);console.log("  "+variable.name+" = "+variable.valuePreview);
      }
    }
  };
  const locateBreakpoint=target=>{
    const all=session.getBreakpoints().filter(item=>item.filePath===sourceFile);
    return all.find(item=>item.id===target)||all.find(item=>String(item.line)===target);
  };
  try{
    const initialized=await request("initialize");
    if(!initialized.success)throw new Error(initialized.error.message);
    while(true){
      const state=await waitForDebugStop(session,()=>executionDone);
      if(state.status==="terminated"||executionDone)break;
      if(state.status!=="paused")continue;
      const position=state.position?(state.position.line+":"+state.position.column):"unknown location";
      console.log("Stopped ("+state.stopReason+") at "+position);printWatches(state);
      while(session.getState().status==="paused"){
        const answer=(await rl.question("["+state.sequence+"] "+position+" (s=step, n=over, b <line> [if expr], bl, c=continue, v=vars, p <expr>, w <name>, stack, q)\n")).trim();
        if(answer===""||answer==="s"||answer==="i"||answer==="step"){
          const result=await request("stepInto");if(!result.success)console.log(" Debugger error:",result.error.message);break;
        }
        if(answer==="n"||answer==="over"){
          const result=await request("stepOver");if(!result.success)console.log(" Debugger error:",result.error.message);break;
        }
        if(answer==="out"||answer==="stepout"){
          const result=await request("stepOut");if(!result.success)console.log(" Debugger error:",result.error.message);break;
        }
        if(answer==="c"||answer==="continue"){
          const result=await request("continue");if(!result.success)console.log(" Debugger error:",result.error.message);break;
        }
        if(answer==="q"||answer==="quit"){
          const result=await request("terminate",{exitCode:0});if(!result.success)console.log(" Debugger error:",result.error.message);
          terminatedByUser=true;controller.abort(Object.assign(new Error("Debug session terminated"),{name:"AbortError"}));break;
        }
        if(answer==="v"||answer==="vars"){printVariables(session.getState());continue;}
        if(answer==="stack"){printStack(session.getState());continue;}
        if(answer==="bl"||answer==="breakpoints"){
          const items=session.getBreakpoints().filter(item=>item.filePath===sourceFile).sort((a,b)=>a.line-b.line);
          console.log(items.length?items.map(item=>item.line+(item.column?":"+item.column:"")+(item.condition?" if "+item.condition:"")+(item.enabled?"":" [disabled]")+" (hits: "+item.hitCount+")").join("\n"):"No breakpoints.");continue;
        }
        const bp=answer.match(/^b(?:reak)?\s+(\d+)(?:\s+if\s+(.+))?$/i);
        if(bp){
          const line=Number(bp[1]),condition=bp[2]?.trim()??null;
          if(!Number.isSafeInteger(line)||line<1){console.log("Breakpoint line must be a positive integer.");continue;}
          if(condition){try{debuggerExpression(condition);}catch(error){console.log("Invalid breakpoint condition:",error.message);continue;}}
          const existing=locateBreakpoint(String(line));
          if(existing&&!condition){
            const result=await request("removeBreakpoint",{id:existing.id});
            if(result.success)console.log("Removed breakpoint at line "+line);else console.log(" Debugger error:",result.error.message);
          }else{
            const breakpoints=session.getBreakpoints().filter(item=>item.filePath===sourceFile&&item.line!==line)
              .map(item=>({id:item.id,line:item.line,column:item.column,condition:item.condition,enabled:item.enabled,verified:item.verified}));
            breakpoints.push({id:existing?.id??("cli:"+line),line,column:existing?.column??null,condition,enabled:existing?.enabled??true,verified:true});
            const result=await request("setBreakpoints",{filePath:sourceFile,breakpoints});
            if(result.success)console.log("Added breakpoint at line "+line+(condition?" if "+condition:""));else console.log(" Debugger error:",result.error.message);
          }
          continue;
        }
        const enable=answer.match(/^(enable|disable)\s+(\S+)$/i);
        if(enable){
          const target=locateBreakpoint(enable[2]);
          if(!target){console.log("Unknown breakpoint: "+enable[2]);continue;}
          const result=await request("setBreakpointEnabled",{id:target.id,enabled:enable[1].toLowerCase()==="enable"});
          if(result.success)console.log((enable[1].toLowerCase()==="enable"?"Enabled":"Disabled")+" breakpoint at line "+target.line);else console.log(" Debugger error:",result.error.message);
          continue;
        }
        const watch=answer.match(/^w(?:atch)?\s+([A-Za-z_][A-Za-z0-9_]*)$/i);
        if(watch){
          const name=watch[1];
          if(watches.has(name)){watches.delete(name);console.log("Removed watch: "+name);}
          else{watches.add(name);console.log("Watching: "+name);const variable=currentVariables(session.getState()).get(name);console.log(" watch:",name,"=",variable?.valuePreview??"<not in scope>");}
          continue;
        }
        if(answer==="w"||answer==="watch"){console.log(watches.size?"Watching: "+[...watches].join(", "):"No watched variables.");continue;}
        const print=answer.match(/^(?:p|print|eval)\s+(.+)$/i);
        if(print){
          const result=await request("evaluate",{expression:print[1]});
          if(result.success)console.log(" =",result.result?.valuePreview??String(result.result));else console.log(" Evaluation error:",result.error.message);
          continue;
        }
        const expand=answer.match(/^(?:x|expand)\s+(\S+)$/i);
        if(expand){
          const result=await request("expandVariable",{id:expand[1],generation:session.getState().generation});
          if(result.success)console.log((result.result.children??[]).map(item=>item.name+" = "+item.valuePreview).join("\n")||"(no children)");
          else console.log(" Expansion error:",result.error.message);
          continue;
        }
        if(answer==="b"||answer==="break"){console.log("Usage: b <line> [if <expr>]");continue;}
        if(answer==="help"||answer==="h"){console.log("s step into, n step over, out step out, b <line> [if expr], bl list, enable/disable <line>, c continue, v variables, p <expr>, x <id> expand, w <name> watch, stack, q quit.");continue;}
        console.log("Unknown debugger command. Enter help for commands.");
      }
    }
    await executionCompletion;
    if(executionError&&!terminatedByUser)throw executionError;
    console.log(terminatedByUser?"Debug session terminated.":"Debug session finished.");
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
  if(command==="lsp"){startLanguageServer();return;}
  if(command==="pkg"){try{await packageCommand(args);}catch(error){throw fileDiagnostic(error,resolve("astra.json"));}return;}
  const file=args.find(value=>!value.startsWith("--"));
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
      if(args.includes("--debug")){
        const sourceFile=payload.instructions.find(instruction=>instruction.source?.filePath)?.source.filePath??absolute;
        await debugProgram(null,{...context,baseDir:dirname(absolute),sourceFile},{engine:"vm",bytecode:payload.instructions,typeChecked:true});
      }else{
        const result=await new VirtualMachine(console.log,{...context,baseDir:dirname(absolute)}).runAsync(payload.instructions);
        console.log("VM finished in",result.steps,"steps");
      }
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
      if(args.includes("--debug")){
        await debugProgram(program,{...context,baseDir:dirname(absolute),sourceFile:absolute},{engine:"vm",bytecode:code,typeChecked:true});
      }else{
        const result=await new VirtualMachine(console.log,{...context,baseDir:dirname(absolute)}).runAsync(code);
        console.log("VM finished in",result.steps,"steps"+(optimized?" (optimized)":""));
      }
    }catch(error){throw fileDiagnostic(error,absolute);}
    return;
  }
  const context=await projectContext(dirname(absolute));
  if(command==="debug"){
    await debugProgram(program,{...context,baseDir:dirname(absolute),sourceFile:absolute},{engine:args.includes("--vm")?"vm":"interpreter"});
    return;
  }
  await new Interpreter(console.log,{...context,baseDir:dirname(absolute),sourceFile:absolute}).run(program);
}
main().catch(error=>{console.error("ASTRA error:",error.message);process.exitCode=1;});
