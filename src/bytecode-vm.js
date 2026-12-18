import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync, lstatSync } from "node:fs";
import { isDeepStrictEqual, inspect } from "node:util";
import { dirname, resolve, relative, isAbsolute, sep, join, normalize, basename, extname } from "node:path";
import { Lexer } from "./lexer.js";
import { Parser } from "./parser.js";
import { resolveProjectFile, parseCSV, stringifyCSV, httpRequest } from "./stdlib.js";
import { BytecodeCompiler } from "./bytecode-compiler.js";
import { Interpreter } from "./interpreter.js";
import { validateBytecode } from "./bytecode-validator.js";
import { throwIfAborted, observeTask } from "./runtime-control.js";

const isWithin=(root,path)=>{const rel=relative(resolve(root),resolve(path));return rel===""||(!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel));};
const splitVMUnionTypes=source=>{const out=[];let angle=0,round=0,start=0;for(let i=0;i<source.length;i++){const c=source[i];if(c==="<")angle++;else if(c===">")angle--;else if(c==="(")round++;else if(c===")")round--;else if(c==="|"&&angle===0&&round===0){out.push(source.slice(start,i).trim());start=i+1;}}out.push(source.slice(start).trim());return out;};
const VM_MISSING_ARGUMENT=Symbol("ASTRA_VM_MISSING_ARGUMENT");
const createDebuggerEnvironment=scopes=>{
  let parent=null;
  for(const values of scopes??[]){
    const current={parent,values,types:new Map(),constants:new Set()};
    current.has=name=>current.values.has(name)||Boolean(current.parent?.has(name));
    current.get=name=>{
      if(current.values.has(name))return current.values.get(name);
      if(current.parent)return current.parent.get(name);
      throw new Error("Unknown name '"+name+"'");
    };
    current.typeOf=name=>current.types.has(name)?current.types.get(name):current.parent?.typeOf(name)??null;
    current.assign=(name,value)=>{
      if(current.values.has(name)){current.values.set(name,value);return;}
      if(current.parent){current.parent.assign(name,value);return;}
      throw new Error("Unknown name '"+name+"'");
    };
    current.define=(name,value,type=null,constant=false)=>{
      if(current.values.has(name))throw new Error("Name '"+name+"' is already declared in this scope");
      current.values.set(name,value);current.types.set(name,type);if(constant)current.constants.add(name);
    };
    parent=current;
  }
  return parent??{parent:null,values:new Map(),get(name){throw new Error("Unknown name '"+name+"'");},has(){return false;},typeOf(){return null;},assign(name){throw new Error("Unknown name '"+name+"'");}};
};

class BytecodeThrown extends Error{constructor(value){super(String(value));this.value=value;}}
const VM_CONSTANTS=Symbol("ASTRA VM constant bindings");
const VM_TYPE_INFO=Symbol("ASTRA VM type information");
const splitVMTypeArgs=source=>{
  const out=[];let depth=0,start=0;
  for(let i=0;i<source.length;i++){
    if(source[i]==="<")depth++;
    else if(source[i]===">")depth--;
    else if(source[i]===","&&depth===0){out.push(source.slice(start,i).trim());start=i+1;}
  }
  out.push(source.slice(start).trim());return out;
};
const ensureVMTypeInfo=scope=>{
  if(!scope[VM_TYPE_INFO])Object.defineProperty(scope,VM_TYPE_INFO,{value:{types:new Map(),bindings:new Map(),typeParams:new Set()}});
  return scope[VM_TYPE_INFO];
};
export class VirtualMachine {
  constructor(output=console.log,options={}){
    this.output=output;this.maxSteps=options.maxSteps??500000;this.budget=options.budget??{steps:0,maxSteps:this.maxSteps,callDepth:0,maxCallDepth:options.maxCallDepth??1000};
    this.baseDir=resolve(options.baseDir??process.cwd());
    this.projectDir=resolve(options.projectDir??this.baseDir);
    this.dependencies=options.dependencies??{};
    this.moduleCache=options.moduleCache??new Map();
    this.loadingModules=options.loadingModules??new Set();
    this.trace=options.trace??null;
    this.debuggerSession=options.debuggerSession??options.debugSession??null;
    this.sourceFile=options.sourceFile??null;
    this.lastDebugEvent=null;
    this.lastDebugContext=null;
    this.debuggerStoppedErrors=options.debuggerStoppedErrors??new WeakSet();
    this.signal=options.signal??options.budget?.signal??null;
    this.cancellationMaskDepth=options.cancellationMaskDepth??0;
    this.typeAliases=options.typeAliases??new Map();
    this.classTypes=options.classTypes??new Map();
    this.collectionConstraints=options.collectionConstraints??new WeakMap();
  }
  getDebugState(){return this.debuggerSession?.getState?.()??null;}
  async evaluateDebugExpression(expression,scopes=this.debugEvaluationScopes??[]){
    if(typeof expression!=="string"||!expression.trim())throw new TypeError("A debugger expression is required");
    const body=new Parser(new Lexer("speak "+expression).scan()).parse().body;
    if(body.length!==1||body[0].type!=="Speak")throw new Error("Expected one expression");
    const evaluator=new Interpreter(()=>{},{env:createDebuggerEnvironment(scopes),sourceFile:this.sourceFile,baseDir:this.baseDir,projectDir:this.projectDir,dependencies:this.dependencies});
    return await evaluator.evaluate(body[0].value);
  }
  _debugContext(scopes,frames,position){
    if(frames.length){
      const stack=frames.map((frame,index)=>({
        id:frame.debugId??`vm-frame-${index+1}`,
        name:frame.name??"<anonymous>",
        location:index===frames.length-1?position:(frame.callSite?{filePath:frame.filePath??position?.filePath??this.sourceFile,line:frame.callSite.line,column:frame.callSite.column}:position),
        scopes:index===frames.length-1?scopes.slice():(frame.debugScopes??[])
      }));
      return {stack};
    }
    return {scopes:scopes.slice()};
  }
  run(code){
    if(this.debuggerSession)throw new Error("ASTRA VM: debugger-enabled execution requires runAsync()");
    validateBytecode(code);
    throwIfAborted(this.signal,"ASTRA VM");
    const iterator=this.execute(code),step=iterator.next();
    if(!step.done)throw new Error("ASTRA VM: asynchronous bytecode requires runAsync()");
    return step.value;
  }
  async runAsync(code){
    validateBytecode(code);
    throwIfAborted(this.signal,"ASTRA VM");
    try{
      const result=await this.consumeAsync(this.execute(code,{asyncMode:true}));
      if(this.debuggerSession&&this.debuggerSession.getState().status!=="terminated")this.debuggerSession.terminate(0);
      return this.debuggerSession?{...result,debugState:this.getDebugState()}:result;
    }catch(error){
      const alreadyStopped=error!==null&&(typeof error==="object"||typeof error==="function")&&this.debuggerStoppedErrors.has(error);
      if(this.debuggerSession&&!alreadyStopped&&this.debuggerSession.getState().status!=="paused"&&this.debuggerSession.getState().status!=="terminated"){
        if(error!==null&&(typeof error==="object"||typeof error==="function"))this.debuggerStoppedErrors.add(error);
        const event=this.lastDebugEvent??{step:this.budget.steps,node:"Error",filePath:this.sourceFile,line:null,column:null,callDepth:this.budget.callDepth};
        const state=this.debuggerSession.stopOnError(error,event,this.lastDebugContext??{scopes:[]});
        if(state?.status==="paused")await this.debuggerSession.waitForResume?.();
      }
      throw error;
    }
  }
  async consumeAsync(iterator){
    let step=iterator.next();
    while(!step.done){
      try{step=iterator.next(await step.value);}
      catch(error){step=iterator.throw(error);}
    }
    return step.value;
  }
  async runAsyncFunction(fn,args,receiver=null){
    const scope=this.prepareFunctionScope(fn,args,receiver),info=ensureVMTypeInfo(scope);
    const runner=new VirtualMachine(this.output,{
      maxSteps:this.maxSteps,budget:this.budget,baseDir:this.baseDir,projectDir:this.projectDir,
      dependencies:this.dependencies,moduleCache:this.moduleCache,loadingModules:this.loadingModules,trace:this.trace,debuggerSession:this.debuggerSession,sourceFile:this.sourceFile,debuggerStoppedErrors:this.debuggerStoppedErrors,signal:this.cancellationMaskDepth>0?null:this.signal,
      typeAliases:this.typeAliases,classTypes:this.classTypes,collectionConstraints:this.collectionConstraints
    });
    if(++this.budget.callDepth>this.budget.maxCallDepth){this.budget.callDepth--;throw new Error("ASTRA VM: call-depth limit exceeded");}
    try{
      const result=await runner.consumeAsync(runner.execute(fn.code,{entry:fn.entry,scopes:[...fn.closureScopes,scope],functionRoot:true,asyncMode:true}));
      this.checkRuntimeType(result,fn.returnType,info.bindings,info.typeParams);
      return result;
    }finally{this.budget.callDepth--;}
  }
  prepareFunctionScope(fn,args,receiver=null){
    const params=(fn.params??[]).map(p=>typeof p==="string"?{name:p,hasDefault:false,annotation:null}:p);
    const required=params.filter(p=>p.hasDefault!==true).length;
    if(args.length<required||args.length>params.length){
      const expected=required===params.length?String(required):required+"-"+params.length;
      throw new Error("ASTRA VM: function '"+fn.name+"' expects "+expected+" argument(s), got "+args.length);
    }
    const scope=new Map(),info={types:new Map(),bindings:new Map(),typeParams:new Set(fn.typeParams??[])};
    Object.defineProperty(scope,VM_CONSTANTS,{value:new Set()});
    Object.defineProperty(scope,VM_TYPE_INFO,{value:info});
    if(receiver&&fn.ownerClass?.parent)scope.set("super",{kind:"bytecode-super",receiver,klass:fn.ownerClass.parent});
    for(let i=0;i<params.length;i++){
      const p=params[i];scope.set(p.name,i<args.length?args[i]:VM_MISSING_ARGUMENT);
      if(p.annotation)info.types.set(p.name,p.annotation);
    }
    for(let i=0;i<params.length;i++)if(i<args.length&&params[i].annotation)this.inferRuntimeGeneric(params[i].annotation,args[i],info.bindings,info.typeParams);
    for(let i=0;i<params.length;i++)if(i<args.length&&params[i].annotation)this.checkRuntimeType(args[i],params[i].annotation,info.bindings,info.typeParams);
    return scope;
  }
  inferRuntimeGeneric(pattern,value,bindings,typeParams){
    if(typeof pattern!=="string")return;
    const union=splitVMUnionTypes(pattern);
    if(union.length>1){
      const actual=value?.kind==="bytecode-instance"?value.klass.name:value instanceof Map?"Map":Array.isArray(value)?"array":value?.kind==="bytecode-task"?"task":value===null?"null":typeof value;
      const selected=union.find(part=>typeParams.has(part))??union.find(part=>part===actual||part.startsWith(actual+"<"));
      if(selected)this.inferRuntimeGeneric(selected,value,bindings,typeParams);
      return;
    }
    if(typeParams.has(pattern)){
      const actual=value?.kind==="bytecode-instance"?value.klass.name:value instanceof Map?"Map":Array.isArray(value)?"array":value?.kind==="bytecode-task"?"task":value===null?"null":typeof value;
      const previous=bindings.get(pattern);
      if(previous&&previous!==actual&&previous!=="any"&&actual!=="any"){
        if(value?.kind==="bytecode-instance"&&this.isSubclassType(value.klass,previous))return;
        const previousClass=this.classTypes.get(previous);
        if(previousClass&&this.isSubclassType(previousClass,actual)){bindings.set(pattern,actual);return;}
        throw new Error("ASTRA VM: generic type "+pattern+" inferred as both "+previous+" and "+actual);
      }
      if(!previous||previous==="any")bindings.set(pattern,actual);
      return;
    }
    const match=pattern.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(!match)return;
    const base=match[1],args=splitVMTypeArgs(match[2]);
    if((base==="array"||base==="list")&&Array.isArray(value)&&args[0]){
      for(const item of value)this.inferRuntimeGeneric(args[0],item,bindings,typeParams);
    }else if((base==="map"||base==="Map")&&value instanceof Map&&args.length===2){
      for(const [key,item] of value){this.inferRuntimeGeneric(args[0],key,bindings,typeParams);this.inferRuntimeGeneric(args[1],item,bindings,typeParams);}
    }
  }
  resolveRuntimeAnnotation(annotation,bindings=new Map(),seen=new Set()){
    if(typeof annotation!=="string"||seen.has(annotation))return annotation;
    seen.add(annotation);
    if(bindings.has(annotation))return this.resolveRuntimeAnnotation(bindings.get(annotation),new Map(),seen);
    if(this.typeAliases.has(annotation))return this.resolveRuntimeAnnotation(this.typeAliases.get(annotation),bindings,seen);
    const union=splitVMUnionTypes(annotation);
    if(union.length>1)return union.map(part=>this.resolveRuntimeAnnotation(part,bindings,new Set(seen))).join(" | ");
    const match=annotation.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(!match)return annotation;
    return match[1]+"<"+splitVMTypeArgs(match[2]).map(part=>this.resolveRuntimeAnnotation(part,bindings,new Set(seen))).join(",")+">";
  }
  rememberCollectionConstraint(value,constraint,bindings=new Map()){
    constraint=constraint.kind==="array"?{...constraint,itemType:this.resolveRuntimeAnnotation(constraint.itemType,bindings)}:{...constraint,keyType:this.resolveRuntimeAnnotation(constraint.keyType,bindings),valueType:this.resolveRuntimeAnnotation(constraint.valueType,bindings)};
    const constraints=this.collectionConstraints.get(value)??[];
    const signature=JSON.stringify(constraint);
    if(!constraints.some(item=>JSON.stringify(item)===signature)){
      constraints.push(constraint);this.collectionConstraints.set(value,constraints);
    }
  }
  checkCollectionMutation(value,key,item){
    for(const constraint of this.collectionConstraints.get(value)??[]){
      if(constraint.kind==="array")this.checkRuntimeType(item,constraint.itemType);
      else if(constraint.kind==="map"){
        this.checkRuntimeType(key,constraint.keyType);
        this.checkRuntimeType(item,constraint.valueType);
      }
    }
  }
  validateTypeAliases(){
    const aliases=new Set(this.typeAliases.keys()),state=new Map();
    const visitType=type=>{
      if(typeof type!=="string")return;
      const union=splitVMUnionTypes(type);
      if(union.length>1){for(const part of union)visitType(part);return;}
      const match=type.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:<(.+)>)?$/);
      if(!match)return;
      if(aliases.has(match[1]))visitAlias(match[1]);
      if(match[2])for(const part of splitVMTypeArgs(match[2]))visitType(part);
    };
    const visitAlias=name=>{
      const status=state.get(name)??0;
      if(status===2)return;
      if(status===1)throw new Error("ASTRA VM: circular type alias involving "+name);
      state.set(name,1);
      visitType(this.typeAliases.get(name));
      state.set(name,2);
    };
    for(const name of aliases)visitAlias(name);
  }
  checkRuntimeType(value,annotation,bindings=new Map(),typeParams=new Set(),seen=new Set(),validateOnly=false){
    if(!annotation||annotation==="any")return;
    if(bindings.has(annotation))return this.checkRuntimeType(value,bindings.get(annotation),new Map(),new Set(),seen,validateOnly);
    let resolved=annotation;
    while(this.typeAliases.has(resolved)){
      if(seen.has(resolved))throw new Error("ASTRA VM: circular type alias "+resolved);
      seen.add(resolved);resolved=this.typeAliases.get(resolved);
    }
    const union=splitVMUnionTypes(resolved);
    if(union.length>1){
      let selected=null,matched=false;
      for(const member of union){try{this.checkRuntimeType(value,member,bindings,typeParams,new Set(seen),true);selected=member;matched=true;break;}catch{}}
      if(!matched)throw new Error("ASTRA VM: type error, expected "+annotation);
      return this.checkRuntimeType(value,selected,bindings,typeParams,new Set(seen),validateOnly);
    }
    const generic=resolved.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(generic){
      const base=generic[1].toLowerCase(),args=splitVMTypeArgs(generic[2]);
      if(base==="array"||base==="list"){
        if(!Array.isArray(value))throw new Error("ASTRA VM: type error, expected "+annotation);
        if(!validateOnly)this.rememberCollectionConstraint(value,{kind:"array",itemType:args[0]},bindings);
        for(const item of value)this.checkRuntimeType(item,args[0],bindings,typeParams,new Set(seen),validateOnly);
        return;
      }
      if(base==="map"){
        if(!(value instanceof Map))throw new Error("ASTRA VM: type error, expected "+annotation);
        if(!validateOnly)this.rememberCollectionConstraint(value,{kind:"map",keyType:args[0],valueType:args[1]},bindings);
        for(const [key,item] of value){
          this.checkRuntimeType(key,args[0],bindings,typeParams,new Set(seen),validateOnly);
          this.checkRuntimeType(item,args[1],bindings,typeParams,new Set(seen),validateOnly);
        }
        return;
      }
      if(base==="task"||base==="promise"){
        if(value?.kind!=="bytecode-task"&&value?.kind!=="task")throw new Error("ASTRA VM: type error, expected "+annotation);
        return;
      }
      throw new Error("ASTRA VM: unsupported generic type "+base);
    }
    const klass=this.classTypes.get(resolved);
    if(klass){
      if(value?.kind!=="bytecode-instance"||!this.isVMSubclass(value.klass,resolved))throw new Error("ASTRA VM: type error, expected "+annotation);
      return;
    }
    const actual=value instanceof Map?"map":Array.isArray(value)?"array":value?.kind==="bytecode-task"?"task":value===null?"null":typeof value==="boolean"?"boolean":typeof value==="number"?"number":typeof value==="string"?"string":value?.kind?.includes("function")?"function":"object";
    if(actual==="number"&&!Number.isFinite(value))throw new Error("ASTRA VM: type error, number must be finite");
    const normalized=({Map:"map",list:"array",promise:"task"})[resolved]??resolved;
    if(normalized!=="any"&&actual!==normalized)throw new Error("ASTRA VM: type error, expected "+annotation+", got "+actual);
  }
  isVMSubclass(klass,name){for(let current=klass;current;current=current.parent)if(current.name===name)return true;return false;}
  *execute(code,options={}){
    const stack=options.stack??[],rootScope=options.rootScope??options.scopes?.[0]??new Map(),constantBindings=new WeakMap();
    const ensureConstants=scope=>{
      let values=scope[VM_CONSTANTS];
      if(!values){values=new Set();Object.defineProperty(scope,VM_CONSTANTS,{value:values});}
      constantBindings.set(scope,values);return values;
    };
    if(!options.rootScope&&!options.scopes?.length)rootScope.set("random",{kind:"bytecode-native-function",name:"random",min:0,max:0,fn:()=>Math.random()});
    let scopes=options.scopes??[rootScope];for(const scope of scopes){ensureConstants(scope);ensureVMTypeInfo(scope);}
    if(!options.rootScope&&!options.scopes?.length)constantBindings.get(rootScope)?.add("random");
    let iterators=new Map(),pc=options.entry??0,steps=0,activeCode=code;
    const functionRoot=Boolean(options.functionRoot),asyncMode=Boolean(options.asyncMode);
    const frames=[],handlers=[];
    let pendingAbort=null;
    const pop=()=>{
      if(!stack.length){
        const pcNow=pc-1,history=activeCode.slice(Math.max(0,pcNow-5),pcNow+1).map(item=>item.op).join(" -> ");
        throw new Error("ASTRA VM: stack underflow at instruction "+pcNow+" ("+(activeCode[pcNow]?.op??"unknown")+"); recent opcodes: "+history);
      }
      return stack.pop();
    };
    const get=name=>{for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(name))return scopes[i].get(name);throw new Error("ASTRA VM: unknown variable '"+name+"'");};
    const define=(name,value,constant=false,annotation=null)=>{
      const scope=scopes[scopes.length-1];
      if(scope.has(name))throw new Error("ASTRA VM: variable '"+name+"' already declared in this scope");
      const info=ensureVMTypeInfo(scope);
      if(annotation){this.checkRuntimeType(value,annotation,info.bindings,info.typeParams);info.types.set(name,annotation);}
      scope.set(name,value);
      if(constant&&constantBindings.get(scope)?.has(name))throw new Error("ASTRA VM: duplicate constant");
      if(constant)constantBindings.get(scope).add(name);
    };
    const assign=(name,value)=>{
      for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(name)){
        if(constantBindings.get(scopes[i])?.has(name))throw new Error("ASTRA VM: cannot reassign constant '"+name+"'");
        const info=ensureVMTypeInfo(scopes[i]),annotation=info.types.get(name);
        if(annotation)this.checkRuntimeType(value,annotation,info.bindings,info.typeParams);
        scopes[i].set(name,value);return;
      }
      throw new Error("ASTRA VM: unknown variable '"+name+"'");
    };
    while(pc<activeCode.length){
      steps++;this.budget.steps++;if(this.budget.steps>this.budget.maxSteps)throw new Error("ASTRA VM: instruction limit exceeded");
      const instruction=activeCode[pc++],a=instruction.args;
      const source=instruction.source??{};
      const position={filePath:source.filePath??this.sourceFile,line:source.line??null,column:source.column??null};
      if(frames.length)frames[frames.length-1].debugScopes=scopes.slice();
      this.debugEvaluationScopes=scopes.slice();
      const debugContext=this._debugContext(scopes,frames,position);
      debugContext.runtime=this;
      debugContext.evaluateCondition=expression=>this.evaluateDebugExpression(expression,scopes);
      this.lastDebugEvent={step:this.budget.steps,node:instruction.op,filePath:position.filePath,line:position.line,column:position.column,callDepth:this.budget.callDepth,callStack:frames.map(frame=>({name:frame.name,filePath:frame.filePath,callSite:frame.callSite}))};
      this.lastDebugContext=debugContext;
      if(this.debuggerSession){
        const stop=yield this.debuggerSession.onExecutionEvent(this.lastDebugEvent,debugContext);
        if(stop?.status==="paused")yield this.debuggerSession.waitForResume();
      }
      try{
        if(!pendingAbort)throwIfAborted(this.signal,"ASTRA VM");
        switch(instruction.op){
        case "CONST":stack.push(a[0]);break;
        case "LOAD":stack.push(get(a[0]));break;
        case "DECLARE":define(a[0],pop());break;
        case "DECLARE_CONST":define(a[0],pop(),true);break;
        case "DECLARE_TYPED":define(a[0],pop(),false,a[1]);break;
        case "DECLARE_TYPED_CONST":define(a[0],pop(),true,a[1]);break;
        case "TYPE_ALIAS":this.typeAliases.set(a[0],a[1]);this.validateTypeAliases();break;
        case "STORE":assign(a[0],pop());break;
        case "PRINT":this.output(pop());break;
        case "POP":pop();break;
        case "DUP":stack.push(stack[stack.length-1]);break;
        case "IS_MISSING":stack.push(pop()===VM_MISSING_ARGUMENT);break;
        case "TO_BOOL":stack.push(Boolean(pop()));break;
        case "ENTER_SCOPE":{const scope=new Map();ensureConstants(scope);scopes.push(scope);break;}
        case "EXIT_SCOPE":if(scopes.length<=1)throw new Error("ASTRA VM: scope underflow");scopes.pop();break;
        case "UNARY":{const v=pop();if(a[0]==="not")stack.push(!v);else if(typeof v==="number")stack.push(a[0]==="-"?-v:v);else throw new Error("ASTRA VM: unary operator requires a number");break;}
        case "BINARY":{const b=pop(),v=pop();stack.push(this.binary(a[0],v,b));break;}
        case "BUILD_ARRAY":{const items=stack.splice(stack.length-a[0],a[0]);stack.push(items);break;}
        case "BUILD_MAP":{const values=stack.splice(stack.length-a[0]*2,a[0]*2),m=new Map();for(let i=0;i<values.length;i+=2)m.set(values[i],values[i+1]);stack.push(m);break;}
        case "SET_INDEX":{
          const value=pop(),i=pop(),obj=pop();
          if(obj instanceof Map){this.checkCollectionMutation(obj,i,value);obj.set(i,value);}
          else if(Array.isArray(obj)&&Number.isInteger(i)&&i>=0&&i<obj.length){this.checkCollectionMutation(obj,null,value);obj[i]=value;}
          else throw new Error("ASTRA VM: invalid index assignment");
          break;
        }
        case "SET_MEMBER":{const value=pop(),obj=pop();if(obj?.kind!=="bytecode-instance")throw new Error("ASTRA VM: member assignment requires an instance");obj.fields.set(a[0],value);break;}
        case "GET_INDEX":{const i=pop(),obj=pop();if(obj instanceof Map){if(!obj.has(i))throw new Error("ASTRA VM: missing map key");stack.push(obj.get(i));}else{if(!Array.isArray(obj)&&typeof obj!=="string")throw new Error("ASTRA VM: value is not indexable");if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("ASTRA VM: index out of range");stack.push(obj[i]);}break;}
        case "GET_MEMBER":{
          const obj=pop();
          if(obj?.kind==="bytecode-module"){
            if(!obj.exports.has(a[0]))throw new Error("ASTRA VM: module has no export '"+a[0]+"'");
            stack.push(obj.exports.get(a[0]));
          }else if((Array.isArray(obj)||typeof obj==="string")&&a[0]==="length")stack.push(obj.length);
          else if(obj instanceof Map&&["size","length"].includes(a[0]))stack.push(obj.size);
          else if(obj instanceof Map){
            const methods={
              get:{min:1,max:1,fn:args=>obj.has(args[0])?obj.get(args[0]):null},
              set:{min:2,max:2,fn:args=>{this.checkCollectionMutation(obj,args[0],args[1]);obj.set(args[0],args[1]);return obj;}},
              has:{min:1,max:1,fn:args=>obj.has(args[0])},
              delete:{min:1,max:1,fn:args=>obj.delete(args[0])},
              keys:{min:0,max:0,fn:()=>Array.from(obj.keys())},
              values:{min:0,max:0,fn:()=>Array.from(obj.values())},
              entries:{min:0,max:0,fn:()=>Array.from(obj.entries())}
            };
            const method=methods[a[0]];
            if(!method)throw new Error("ASTRA VM: unsupported map property '"+a[0]+"'");
            stack.push({kind:"bytecode-native-function",name:"map."+a[0],...method});
          }else if(Array.isArray(obj)){
            const methods={
              push:{min:1,max:1,fn:args=>{this.checkCollectionMutation(obj,null,args[0]);obj.push(args[0]);return obj.length;}},
              pop:{min:0,max:0,fn:()=>obj.length?obj.pop():null},
              includes:{min:1,max:1,fn:args=>obj.includes(args[0])},
              join:{min:0,max:1,fn:args=>obj.join(args[0]??",")},
              slice:{min:0,max:2,fn:args=>obj.slice(args[0]??0,args[1])}
            };
            const method=methods[a[0]];
            if(!method)throw new Error("ASTRA VM: unsupported array property '"+a[0]+"'");
            stack.push({kind:"bytecode-native-function",name:"array."+a[0],...method});
          }else if(typeof obj==="string"){
            const methods={
              upper:{min:0,max:0,fn:()=>obj.toUpperCase()},
              lower:{min:0,max:0,fn:()=>obj.toLowerCase()},
              trim:{min:0,max:0,fn:()=>obj.trim()},
              includes:{min:1,max:1,fn:args=>obj.includes(String(args[0]))},
              split:{min:0,max:1,fn:args=>obj.split(args[0]??"")},
              replace:{min:2,max:2,fn:args=>obj.replaceAll(String(args[0]),String(args[1]))}
            };
            const method=methods[a[0]];
            if(!method)throw new Error("ASTRA VM: unsupported string property '"+a[0]+"'");
            stack.push({kind:"bytecode-native-function",name:"string."+a[0],...method});
          }else if(obj?.kind==="bytecode-instance"){
            if(obj.fields.has(a[0]))stack.push(obj.fields.get(a[0]));
            else{const method=this.findMethod(obj.klass,a[0]);if(!method)throw new Error("ASTRA VM: class '"+obj.klass.name+"' has no member '"+a[0]+"'");stack.push({kind:"bytecode-bound-method",fn:method,receiver:obj});}
          }else if(obj?.kind==="bytecode-super"){
            const method=this.findMethod(obj.klass,a[0]);if(!method)throw new Error("ASTRA VM: parent class has no method '"+a[0]+"'");stack.push({kind:"bytecode-bound-method",fn:method,receiver:obj.receiver});
          }else throw new Error("ASTRA VM: unsupported property '"+a[0]+"'");
          break;
        }
        case "JUMP":pc=a[0];break;
        case "JUMP_IF_FALSE":if(!pop())pc=a[0];break;
        case "ITER_INIT":{const iterable=pop();if(!Array.isArray(iterable)&&typeof iterable!=="string"&&!(iterable instanceof Map))throw new Error("ASTRA VM: for requires array, string, or map");const values=iterable instanceof Map?Array.from(iterable.keys()):Array.from(iterable);iterators.set(a[1],{values,index:0});if(!values.length){pc=a[2];break;}define(a[0],values[0]);break;}
        case "ITER_NEXT":{const state=iterators.get(a[1]);if(!state)throw new Error("ASTRA VM: invalid iterator state");state.index++;if(state.index>=state.values.length){pc=a[3];}else{assign(a[0],state.values[state.index]);pc=a[2];}break;}
        case "ITER_END":iterators.delete(a[0]);break;
        case "ITER_DROP":iterators.delete(a[0]);break;
        case "MAKE_FUNCTION":case "MAKE_ASYNC_FUNCTION":stack.push({kind:"bytecode-function",name:a[0],entry:a[1],end:a[2],params:(Array.isArray(a[3])?a[3]:a[3].params),returnType:Array.isArray(a[3])?(a[3].returnType??null):(a[3].returnType??null),typeParams:Array.isArray(a[3])?(a[3].typeParams??[]):(a[3].typeParams??[]),async:instruction.op==="MAKE_ASYNC_FUNCTION",closureScopes:scopes.slice(),code:activeCode});break;
        case "MAKE_CLASS":{
          const [name,parentName,descriptors]=a,parent=parentName?get(parentName):null;
          if(parent&&parent.kind!=="bytecode-class")throw new Error("ASTRA VM: parent '"+parentName+"' is not a class");
          const klass={kind:"bytecode-class",name,parent,methods:new Map()};
          this.classTypes.set(name,klass);
          for(const descriptor of descriptors){
            const method={kind:"bytecode-function",name:name+"."+descriptor.name,entry:descriptor.entry,end:descriptor.end,params:descriptor.params,returnType:descriptor.returnType??descriptor.params.returnType??null,typeParams:descriptor.typeParams??descriptor.params.typeParams??[],async:Boolean(descriptor.async),closureScopes:scopes.slice(),ownerClass:klass,code:activeCode};
            klass.methods.set(descriptor.name,method);
          }
          stack.push(klass);break;
        }
        case "CALL":{
          const count=a[0],args=stack.splice(stack.length-count,count),callee=pop();
          let fn=callee,callArgs=args,receiver=null,constructInstance=null;
          if(callee?.kind==="bytecode-bound-method"){fn=callee.fn;receiver=callee.receiver;callArgs=[receiver,...args];}
          else if(callee?.kind==="bytecode-class"){
            constructInstance={kind:"bytecode-instance",klass:callee,fields:new Map()};
            const initializer=this.findMethod(callee,"init");
            if(!initializer){if(args.length)throw new Error("ASTRA VM: class '"+callee.name+"' takes no arguments");stack.push(constructInstance);break;}
            if(initializer.async){
              yield this.runAsyncFunction(initializer,[constructInstance,...args],constructInstance);
              stack.push(constructInstance);break;
            }
            fn=initializer;receiver=constructInstance;callArgs=[receiver,...args];
          }
          if(fn?.kind==="bytecode-async-native-function"){
            if(callArgs.length<fn.min||callArgs.length>fn.max)throw new Error("ASTRA VM: "+fn.name+" expects "+(fn.min===fn.max?fn.min:fn.min+"-"+fn.max)+" argument(s)");
            stack.push({kind:"bytecode-task",promise:observeTask(Promise.resolve().then(()=>fn.fn(callArgs)))});break;
          }
          if(fn?.kind==="bytecode-native-function"){
            if(callArgs.length<fn.min||callArgs.length>fn.max)throw new Error("ASTRA VM: "+fn.name+" expects "+(fn.min===fn.max?fn.min:fn.min+"-"+fn.max)+" argument(s)");
            stack.push(fn.fn(callArgs));break;
          }
          if(fn?.kind!=="bytecode-function")throw new Error("ASTRA VM: value is not callable");
          if(fn.async){
            stack.push({kind:"bytecode-task",promise:observeTask(this.runAsyncFunction(fn,callArgs,receiver))});
            break;
          }
          const parameterNames=fn.params.map(p=>typeof p==="string"?p:p.name);
          const required=fn.params.filter(p=>typeof p==="string"||p.hasDefault!==true).length;
          if(callArgs.length<required||callArgs.length>fn.params.length)throw new Error("ASTRA VM: function '"+fn.name+"' expects "+(required===fn.params.length?required:required+"-"+fn.params.length)+" argument(s), got "+callArgs.length);
          const scope=this.prepareFunctionScope(fn,callArgs,receiver);
          if(++this.budget.callDepth>this.budget.maxCallDepth){this.budget.callDepth--;throw new Error("ASTRA VM: call-depth limit exceeded");}
          const stackBase=stack.length,calleeScopes=[...fn.closureScopes,scope];
          frames.push({returnPc:pc,stackBase,scopes,iterators,constructInstance,handlerDepth:handlers.length,code:activeCode,returnType:fn.returnType??null,typeInfo:ensureVMTypeInfo(scope),name:fn.name??"<anonymous>",filePath:instruction.source?.filePath??this.sourceFile,callSite:instruction.source??null,debugScopes:calleeScopes,debugId:`vm-frame-${frames.length+1}-${this.budget.callDepth}`});
          scopes=calleeScopes;iterators=new Map();activeCode=fn.code??activeCode;pc=fn.entry;break;
        }
        case "IMPORT":{const imported=asyncMode?yield this.importModuleAsync(a[0]):this.importModule(a[0]);define(a[1],imported);break;}
        case "TRY_BEGIN":case "TRY_BEGIN_FINALLY":handlers.push({catchPc:a[0],stackDepth:stack.length,scopes:scopes.slice(),iterators:new Map(iterators),frameDepth:frames.length,code:activeCode,cancellationFinalizer:instruction.op==="TRY_BEGIN_FINALLY"});break;
        case "TRY_END":{const active=handlers[handlers.length-1];if(!active||active.frameDepth!==frames.length)throw new Error("ASTRA VM: exception handler stack mismatch");handlers.pop();break;}
        case "AWAIT":{
          const pending=pop();
          if(pending?.kind==="bytecode-task"||pending?.kind==="task")stack.push(yield Promise.resolve(pending.promise));
          else if(pending?.kind==="resolved")stack.push(pending.value);
          else stack.push(pending);
          break;
        }
        case "THROW":{const value=pop();if(value?.kind==="bytecode-abort"){this.cancellationMaskDepth=Math.max(0,this.cancellationMaskDepth-1);throw value.error;}throw new BytecodeThrown(value);}
        case "RETURN":{
          const value=pop();
          if(!frames.length){if(functionRoot)return value;throw new Error("ASTRA VM: RETURN outside a function");}
          const frame=frames[frames.length-1];
          this.checkRuntimeType(value,frame.returnType,frame.typeInfo.bindings,frame.typeInfo.typeParams);
          frames.pop();this.budget.callDepth--;
          stack.length=frame.stackBase;scopes=frame.scopes;iterators=frame.iterators;handlers.length=frame.handlerDepth;activeCode=frame.code;pc=frame.returnPc;stack.push(frame.constructInstance??value);break;
        }
        case "HALT":if(frames.length)throw new Error("ASTRA VM: HALT inside a function");if(this.debuggerSession)this.debuggerSession.terminate(0);return{stack,environment:rootScope,steps};
        default:throw new Error("ASTRA VM: unknown opcode "+instruction.op);
      }}catch(error){
        const cancellation=error?.name==="AbortError";
        let handlerIndex=-1;
        for(let i=handlers.length-1;i>=0;i--){
          if(handlers[i].frameDepth<=frames.length&&(!cancellation||handlers[i].cancellationFinalizer)){handlerIndex=i;break;}
        }
        if(handlerIndex>=0){
          if(cancellation){pendingAbort=error;this.cancellationMaskDepth++;}
          const handler=handlers[handlerIndex];
          while(frames.length>handler.frameDepth){
            const frame=frames.pop();this.budget.callDepth--;
            stack.length=frame.stackBase;scopes=frame.scopes;iterators=frame.iterators;activeCode=frame.code;pc=frame.returnPc;handlers.length=frame.handlerDepth;
          }
          handlers.length=handlerIndex;
          stack.length=handler.stackDepth;scopes=handler.scopes;iterators=handler.iterators;activeCode=handler.code;
          stack.push(cancellation?{kind:"bytecode-abort",error}:error instanceof BytecodeThrown?error.value:String(error?.message??error));
          pc=handler.catchPc;
        }else{
          if(pendingAbort&&error!==pendingAbort){pendingAbort=null;this.cancellationMaskDepth=Math.max(0,this.cancellationMaskDepth-1);}
          const alreadyStopped=error!==null&&(typeof error==="object"||typeof error==="function")&&this.debuggerStoppedErrors.has(error);
          if(this.debuggerSession&&!alreadyStopped&&this.debuggerSession.getState().status!=="paused"){
            if(error!==null&&(typeof error==="object"||typeof error==="function"))this.debuggerStoppedErrors.add(error);
            if(frames.length)frames[frames.length-1].debugScopes=scopes.slice();
            const errorContext=this._debugContext(scopes,frames,position);
            this.lastDebugContext=errorContext;
            const stopped=this.debuggerSession.stopOnError(error,this.lastDebugEvent??{step:this.budget.steps,node:instruction.op,...position,callDepth:this.budget.callDepth},errorContext);
            if(stopped?.status==="paused")yield this.debuggerSession.waitForResume();
          }
          while(frames.length){frames.pop();this.budget.callDepth--;}
          const source=instruction.source;
          if(source&&!error.astDiagnostic){
            error.message="ASTRA "+source.line+":"+source.column+": "+error.message;
            error.astDiagnostic=true;
          }
          throw error;
        }
      }
      if(this.trace)this.trace({pc:pc-1,op:instruction.op,codeSize:activeCode.length,stackDepth:stack.length,stackKinds:stack.map(value=>value?.kind??typeof value),scopes:scopes.map(scope=>Array.from(scope.keys()))});
    }
    return{stack,environment:scopes[0],steps};
  }
  isSubclassType(klass,name){
    for(let current=klass;current;current=current.parent)if(current.name===name)return true;
    return false;
  }
  findMethod(klass,name){for(let current=klass;current;current=current.parent){const method=current.methods.get(name);if(method)return method;}return null;}
  standardModule(source){
    const module={kind:"bytecode-module",exports:new Map()};
    const add=(name,min,max,fn)=>module.exports.set(name,{kind:"bytecode-native-function",name:"std."+source+"."+name,min,max,fn});
    const number=value=>{if(typeof value!=="number"||!Number.isFinite(value))throw new Error("ASTRA VM: expected a finite number");return value;};
    if(source==="std/math"){
      for(const [name,fn] of Object.entries({abs:Math.abs,floor:Math.floor,ceil:Math.ceil,round:Math.round,sqrt:Math.sqrt,sin:Math.sin,cos:Math.cos,tan:Math.tan,log:Math.log,exp:Math.exp}))add(name,1,1,args=>fn(number(args[0])));
      for(const [name,fn] of Object.entries({min:Math.min,max:Math.max,pow:Math.pow}))add(name,2,2,args=>fn(...args.map(number)));
      module.exports.set("PI",Math.PI);module.exports.set("E",Math.E);return module;
    }
    if(source==="std/text"){
      add("length",1,1,args=>String(args[0]).length);
      add("upper",1,1,args=>String(args[0]).toUpperCase());
      add("lower",1,1,args=>String(args[0]).toLowerCase());
      add("trim",1,1,args=>String(args[0]).trim());
      add("contains",2,2,args=>String(args[0]).includes(String(args[1])));
      add("split",2,2,args=>String(args[0]).split(String(args[1])));
      add("join",2,2,args=>{if(!Array.isArray(args[0]))throw new Error("ASTRA VM: text.join expects an array");return args[0].join(String(args[1]));});
      return module;
    }
    if(source==="std/array"){
      add("length",1,1,args=>{if(!Array.isArray(args[0]))throw new Error("ASTRA VM: array.length expects an array");return args[0].length;});
      add("push",2,2,args=>{if(!Array.isArray(args[0]))throw new Error("ASTRA VM: array.push expects an array");this.checkCollectionMutation(args[0],null,args[1]);args[0].push(args[1]);return args[0].length;});
      add("pop",1,1,args=>{if(!Array.isArray(args[0]))throw new Error("ASTRA VM: array.pop expects an array");return args[0].pop();});
      add("sort",1,1,args=>{if(!Array.isArray(args[0]))throw new Error("ASTRA VM: array.sort expects an array");return [...args[0]].sort((x,y)=>typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y)));});
      add("reverse",1,1,args=>{if(!Array.isArray(args[0]))throw new Error("ASTRA VM: array.reverse expects an array");return [...args[0]].reverse();});
      return module;
    }
    if(source==="std/random"){
      add("random",0,0,()=>Math.random());
      add("integer",2,2,args=>{const min=number(args[0]),max=number(args[1]);if(!Number.isInteger(min)||!Number.isInteger(max)||max<min)throw new Error("ASTRA VM: random.integer expects integer min <= max");return Math.floor(Math.random()*(max-min+1))+min;});
      return module;
    }
    if(source==="std/sequence"){
      add("range",1,3,args=>{
        const start=args.length===1?0:number(args[0]),end=number(args.length===1?args[0]:args[1]),step=args.length===3?number(args[2]):1;
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(step)||step===0)throw new Error("ASTRA VM: range expects safe integer bounds and non-zero safe integer step");
        const length=Math.max(0,Math.ceil((end-start)/step));if(length>50000)throw new Error("ASTRA VM: range length exceeds 50000");
        const values=[];for(let value=start;step>0?value<end:value>end;value+=step)values.push(value);return values;
      });
      return module;
    }
    if(source==="std/json"){
      const toAstra=value=>{
        if(Array.isArray(value))return value.map(toAstra);
        if(value&&typeof value==="object")return new Map(Object.entries(value).map(([key,item])=>[key,toAstra(item)]));
        return value;
      };
      const fromAstra=(value,seen=new WeakSet())=>{
        if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number")return value;
        if(Array.isArray(value)){
          if(seen.has(value))throw new Error("ASTRA VM: json.stringify does not support circular values");
          seen.add(value);const result=value.map(item=>fromAstra(item,seen));seen.delete(value);return result;
        }
        if(value instanceof Map){
          if(seen.has(value))throw new Error("ASTRA VM: json.stringify does not support circular values");
          seen.add(value);const result=Object.create(null);
          for(const [key,item] of value){if(typeof key!=="string")throw new Error("ASTRA VM: json.stringify requires string map keys");result[key]=fromAstra(item,seen);}
          seen.delete(value);return result;
        }
        throw new Error("ASTRA VM: json.stringify supports only JSON values, arrays and maps");
      };
      add("parse",1,1,args=>{if(typeof args[0]!=="string")throw new Error("ASTRA VM: json.parse expects a string");return toAstra(JSON.parse(args[0]));});
      add("stringify",1,2,args=>{
        const space=args[1]??0;
        if(!(typeof space==="number"&&Number.isInteger(space)&&space>=0&&space<=10)&&!(typeof space==="string"&&space.length<=10))throw new Error("ASTRA VM: invalid json.stringify indentation");
        return JSON.stringify(fromAstra(args[0]),null,space);
      });
      return module;
    }
    if(source==="std/path"){
      add("join",1,8,args=>join(...args.map(String)));
      add("resolve",1,8,args=>resolve(this.baseDir,...args.map(String)));
      add("normalize",1,1,args=>normalize(String(args[0])));
      add("basename",1,2,args=>basename(String(args[0]),args[1]===undefined?undefined:String(args[1])));
      add("dirname",1,1,args=>dirname(String(args[0])));
      add("extname",1,1,args=>extname(String(args[0])));
      add("isAbsolute",1,1,args=>isAbsolute(String(args[0])));
      add("relative",2,2,args=>relative(String(args[0]),String(args[1])));
      return module;
    }
    if(source==="std/time"){
      add("now",0,0,()=>Date.now());
      add("unix",0,0,()=>Math.floor(Date.now()/1000));
      add("iso",0,1,args=>{const date=new Date(args.length?number(args[0]):Date.now());if(!Number.isFinite(date.getTime()))throw new Error("ASTRA VM: time.iso received an invalid timestamp");return date.toISOString();});
      add("parse",1,1,args=>{const value=Date.parse(String(args[0]));if(!Number.isFinite(value))throw new Error("ASTRA VM: time.parse received an invalid date string");return value;});
      return module;
    }
    if(source==="std/csv"){
      add("parse",1,2,args=>parseCSV(args[0],args[1]??","));
      add("stringify",1,2,args=>stringifyCSV(args[0],args[1]??","));
      return module;
    }
    if(source==="std/fs"){
      const file=args=>resolveProjectFile(this.projectDir,this.baseDir,args[0],true);
      add("readText",1,1,args=>readFileSync(file(args),"utf8"));
      add("writeText",2,2,args=>{const target=resolveProjectFile(this.projectDir,this.baseDir,args[0],false);writeFileSync(target,String(args[1]),"utf8");return null;});
      add("exists",1,1,args=>existsSync(resolveProjectFile(this.projectDir,this.baseDir,args[0],false)));
      add("list",1,1,args=>readdirSync(file(args)).sort());
      return module;
    }
    if(source==="std/http"){
      const asyncAdd=(name,min,max,fn)=>module.exports.set(name,{kind:"bytecode-async-native-function",name:"http."+name,min,max,fn});
      asyncAdd("get",1,2,args=>httpRequest(args[0],"GET",null,"text/plain",args[1]??10000));
      asyncAdd("post",2,4,args=>httpRequest(args[0],"POST",args[1],args[2]??"text/plain",args[3]??10000));
      return module;
    }
    if(source==="std/test"){
      const format=value=>inspect(value,{depth:4,colors:false,breakLength:100});
      add("assert",1,2,args=>{if(!Boolean(args[0]))throw new Error(args[1]===undefined?"Assertion failed":String(args[1]));return true;});
      add("equal",2,3,args=>{if(!Object.is(args[0],args[1]))throw new Error(args[2]===undefined?"Expected "+format(args[0])+" to equal "+format(args[1]):String(args[2]));return true;});
      add("notEqual",2,3,args=>{if(Object.is(args[0],args[1]))throw new Error(args[2]===undefined?"Expected values to differ, both were "+format(args[0]):String(args[2]));return true;});
      add("deepEqual",2,3,args=>{if(!isDeepStrictEqual(args[0],args[1]))throw new Error(args[2]===undefined?"Expected deep equality: "+format(args[0])+" vs "+format(args[1]):String(args[2]));return true;});
      add("contains",2,3,args=>{
        const [container,item,message]=args;
        const found=typeof container==="string"?container.includes(String(item)):Array.isArray(container)?container.includes(item):container instanceof Map?container.has(item):false;
        if(!found)throw new Error(message===undefined?"Expected container to include "+format(item):String(message));
        return true;
      });
      add("fail",0,1,args=>{throw new Error(args.length?String(args[0]):"Explicit test failure");});
      return module;
    }
    if(source==="std/async"){
      const asyncAdd=(name,min,max,fn)=>module.exports.set(name,{kind:"bytecode-async-native-function",name:"async."+name,min,max,fn});
      asyncAdd("sleep",1,1,args=>new Promise(resolvePromise=>setTimeout(resolvePromise,Math.max(0,Math.min(30000,number(args[0]))))));
      asyncAdd("resolve",1,1,args=>Promise.resolve(args[0]));
      return module;
    }
    return null;
  }
  async importModuleAsync(source){
    const standard=this.standardModule(source);if(standard)return standard;
    const dependency=this.dependencies[source];
    let path,packageRoot=null;
    if(dependency){
      packageRoot=resolve(this.projectDir,dependency.path);
      if(!isWithin(resolve(this.projectDir,"packages"),packageRoot))throw new Error("ASTRA VM: package import escapes packages directory: "+source);
      path=resolve(packageRoot,dependency.entry);
      if(!isWithin(packageRoot,path))throw new Error("ASTRA VM: package entry escapes package directory: "+source);
    }else{
      if(isAbsolute(source)||/^[A-Za-z]:/.test(source))throw new Error("ASTRA VM: absolute module paths are not allowed");
      path=resolve(this.baseDir,source);
      if(!isWithin(this.projectDir,path))throw new Error("ASTRA VM: module import escapes project directory: "+source);
    }
    const projectReal=realpathSync(this.projectDir),realPath=realpathSync(path);
    if(packageRoot){
      const packagesPath=resolve(this.projectDir,"packages");
      if(lstatSync(packagesPath).isSymbolicLink())throw new Error("ASTRA VM: packages directory cannot be a symbolic link");
      const realPackages=realpathSync(packagesPath),realPackageRoot=realpathSync(packageRoot);
      if(!isWithin(projectReal,realPackages)||!isWithin(realPackages,realPackageRoot)||!isWithin(realPackageRoot,realPath))throw new Error("ASTRA VM: module resolves outside its real package boundary: "+source);
    }else if(!isWithin(projectReal,realPath)){
      throw new Error("ASTRA VM: module resolves outside the real project directory: "+source);
    }
    const cached=this.moduleCache.get(realPath);
    if(cached){
      if(this.loadingModules.has(realPath))throw new Error("ASTRA VM: circular module import detected: "+source);
      return cached;
    }
    const module={kind:"bytecode-module",exports:new Map()};
    this.moduleCache.set(realPath,module);this.loadingModules.add(realPath);
    try{
      const program=new Parser(new Lexer(readFileSync(realPath,"utf8")).scan()).parse();
      const code=new BytecodeCompiler({filePath:realPath}).compile(program);
      const child=new VirtualMachine(this.output,{
        maxSteps:this.maxSteps,budget:this.budget,baseDir:dirname(realPath),projectDir:this.projectDir,
        dependencies:this.dependencies,moduleCache:this.moduleCache,loadingModules:this.loadingModules,trace:this.trace,debuggerSession:this.debuggerSession,sourceFile:realPath,debuggerStoppedErrors:this.debuggerStoppedErrors,signal:this.cancellationMaskDepth>0?null:this.signal,
        typeAliases:this.typeAliases,classTypes:this.classTypes,collectionConstraints:this.collectionConstraints
      });
      const result=await child.runAsync(code);
      for(const node of program.body){
        if(node.exported&&["Declare","Function","Class"].includes(node.type))module.exports.set(node.name,result.environment.get(node.name));
      }
      return module;
    }catch(error){this.moduleCache.delete(realPath);throw error;}
    finally{this.loadingModules.delete(realPath);}
  }
  importModule(source){
    const standard=this.standardModule(source);if(standard)return standard;
    const dependency=this.dependencies[source];
    let path,packageRoot=null;
    if(dependency){
      packageRoot=resolve(this.projectDir,dependency.path);
      if(!isWithin(resolve(this.projectDir,"packages"),packageRoot))throw new Error("ASTRA VM: package import escapes packages directory: "+source);
      path=resolve(packageRoot,dependency.entry);
      if(!isWithin(packageRoot,path))throw new Error("ASTRA VM: package entry escapes package directory: "+source);
    }else{
      if(isAbsolute(source)||/^[A-Za-z]:/.test(source))throw new Error("ASTRA VM: absolute module paths are not allowed");
      path=resolve(this.baseDir,source);
      if(!isWithin(this.projectDir,path))throw new Error("ASTRA VM: module import escapes project directory: "+source);
    }
    const projectReal=realpathSync(this.projectDir),realPath=realpathSync(path);
    if(packageRoot){
      const packagesPath=resolve(this.projectDir,"packages");
      if(lstatSync(packagesPath).isSymbolicLink())throw new Error("ASTRA VM: packages directory cannot be a symbolic link");
      const realPackages=realpathSync(packagesPath),realPackageRoot=realpathSync(packageRoot);
      if(!isWithin(projectReal,realPackages)||!isWithin(realPackages,realPackageRoot)||!isWithin(realPackageRoot,realPath))throw new Error("ASTRA VM: module resolves outside its real package boundary: "+source);
    }else if(!isWithin(projectReal,realPath)){
      throw new Error("ASTRA VM: module resolves outside the real project directory: "+source);
    }
    let module=this.moduleCache.get(realPath);
    if(module){
      if(this.loadingModules.has(realPath))throw new Error("ASTRA VM: circular module import detected: "+source);
      return module;
    }
    module={kind:"bytecode-module",exports:new Map()};
    this.moduleCache.set(realPath,module);
    this.loadingModules.add(realPath);
    try{
      const program=new Parser(new Lexer(readFileSync(realPath,"utf8")).scan()).parse();
      const code=new BytecodeCompiler({filePath:realPath}).compile(program);
      const functionRanges=code.flatMap((item,index)=>item.op==="MAKE_FUNCTION"||item.op==="MAKE_ASYNC_FUNCTION"?[{start:item.args[1],end:item.args[2]}]:item.op==="MAKE_CLASS"?item.args[2].map(method=>({start:method.entry,end:method.end})):[]);
      const hasTopLevelAwait=code.some((item,index)=>item.op==="AWAIT"&&!functionRanges.some(range=>range.start<=index&&index<range.end));
      if(hasTopLevelAwait)throw new Error("ASTRA VM: asynchronous bytecode requires runAsync()");
      const child=new VirtualMachine(this.output,{
        maxSteps:this.maxSteps,baseDir:dirname(realPath),projectDir:this.projectDir,sourceFile:realPath,
        dependencies:this.dependencies,moduleCache:this.moduleCache,loadingModules:this.loadingModules,signal:this.cancellationMaskDepth>0?null:this.signal,
        typeAliases:this.typeAliases,classTypes:this.classTypes,collectionConstraints:this.collectionConstraints
      });
      const result=child.run(code);
      for(const node of program.body){
        if(node.exported&&["Declare","Function","Class"].includes(node.type))module.exports.set(node.name,result.environment.get(node.name));
      }
      return module;
    }catch(error){this.moduleCache.delete(realPath);throw error;}
    finally{this.loadingModules.delete(realPath);}
  }
  binary(op,a,b){
    if(op==="and")return Boolean(a)&&Boolean(b);if(op==="or")return Boolean(a)||Boolean(b);
    if(op==="==")return a===b;if(op==="!=")return a!==b;
    if(["<","<=",">",">="].includes(op)){if(typeof a!==typeof b)throw new Error("ASTRA VM: cannot compare different types");return{"<":a<b,"<=":a<=b,">":a>b,">=":a>=b}[op];}
    if(op==="+"&&(typeof a==="string"||typeof b==="string"))return String(a)+String(b);
    if(typeof a!=="number"||typeof b!=="number"||!Number.isFinite(a)||!Number.isFinite(b))throw new Error("ASTRA VM: arithmetic requires finite numbers");
    let result;
    switch(op){case "+":result=a+b;break;case "-":result=a-b;break;case "*":result=a*b;break;case "/":if(b===0)throw new Error("Division by zero");result=a/b;break;case "%":if(b===0)throw new Error("Division by zero");result=a%b;break;case "^":result=a**b;break;default:throw new Error("ASTRA VM: unknown operator "+op);}
    if(!Number.isFinite(result))throw new Error("ASTRA VM: arithmetic result must be finite");
    return result;
  }
}
