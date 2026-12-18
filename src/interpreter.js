import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync, lstatSync } from "node:fs";
import { isDeepStrictEqual, inspect } from "node:util";
import { dirname, resolve, relative, isAbsolute, sep, join, normalize, basename, extname } from "node:path";
import { Lexer } from "./lexer.js";
import { Parser } from "./parser.js";
import { resolveProjectFile, parseCSV, stringifyCSV, httpRequest } from "./stdlib.js";
import { throwIfAborted, observeTask } from "./runtime-control.js";

class Environment {
  constructor(parent=null){this.parent=parent;this.values=new Map();this.types=new Map();this.constants=new Set();}
  define(name,value,type=null,constant=false){if(this.values.has(name))throw new Error("Name '"+name+"' is already declared in this scope");this.values.set(name,value);this.types.set(name,type);if(constant)this.constants.add(name);}
  has(name){return this.values.has(name)||Boolean(this.parent?.has(name));}
  get(name){if(this.values.has(name))return this.values.get(name);if(this.parent)return this.parent.get(name);throw new Error("Unknown name '"+name+"'");}
  typeOf(name){if(this.types.has(name))return this.types.get(name);return this.parent?.typeOf(name)??null;}
  assign(name,value){if(this.values.has(name)){if(this.constants.has(name))throw new Error("Cannot reassign constant '"+name+"'");this.values.set(name,value);return;}if(this.parent){this.parent.assign(name,value);return;}throw new Error("Unknown name '"+name+"'");}
}
class ReturnSignal extends Error{constructor(value){super("return");this.value=value;}}
class BreakSignal extends Error{}
class ContinueSignal extends Error{}
class AstraThrown extends Error{constructor(value){super(String(value));this.name="AstraThrown";this.value=value;}}
const isControl=e=>e instanceof ReturnSignal||e instanceof BreakSignal||e instanceof ContinueSignal;
const splitTypeArgs=source=>{const out=[];let depth=0,start=0;for(let i=0;i<source.length;i++){if(source[i]==="<")depth++;else if(source[i]===">")depth--;else if(source[i]===","&&depth===0){out.push(source.slice(start,i).trim());start=i+1;}}out.push(source.slice(start).trim());return out;};
const splitUnionTypes=source=>{const out=[];let angle=0,round=0,start=0;for(let i=0;i<source.length;i++){const c=source[i];if(c==="<")angle++;else if(c===">")angle--;else if(c==="(")round++;else if(c===")")round--;else if(c==="|"&&angle===0&&round===0){out.push(source.slice(start,i).trim());start=i+1;}}out.push(source.slice(start).trim());return out;};
const isWithin=(root,path)=>{const rel=relative(resolve(root),resolve(path));return rel===""||(!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel));};

export class Interpreter {
  constructor(output=console.log,options={}){
    this.output=output;this.env=options.env??new Environment();if(!this.env.has("random"))this.env.define("random",{kind:"native-function",name:"random",min:0,max:0,fn:()=>Math.random()},"function",true);this.steps=0;this.budget=options.budget??{steps:0,maxSteps:options.maxSteps??500000,callDepth:0,maxCallDepth:options.maxCallDepth??1000};this.signal=options.signal??options.budget?.signal??null;this.cancellationMaskDepth=0;this.loopDepth=0;this.functionDepth=0;this.sourceFile=options.sourceFile??null;this.lastLocation=null;this.callStack=options.callStack??[];this.debugNodeDepth=0;
    this.baseDir=options.baseDir??process.cwd();this.projectDir=options.projectDir??this.baseDir;this.dependencies=options.dependencies??{};this.moduleCache=options.moduleCache??new Map();this.loadingModules=options.loadingModules??new Set();this.trace=options.trace??null;this.debugger=options.debugger??null;this.debuggerSession=options.debuggerSession??options.debugSession??null;this.debuggerErrorSeen=options.debuggerErrorSeen??new WeakSet();this.genericBindings=new Map();this.collectionConstraints=options.collectionConstraints??new WeakMap();
    this.types=new Map([["number","number"],["string","string"],["boolean","boolean"],["array","array"],["function","function"],["any","any"],["null","null"],["Map","map"],["map","map"],["list","array"],["task","task"],["promise","task"]]);
  }
  async prepareTopLevelDeclarations(program){
    const body=program.body??[];
    const aliases=body.filter(node=>node.type==="TypeAlias");
    const imports=body.filter(node=>node.type==="Import");
    const functions=body.filter(node=>node.type==="Function");
    const classes=body.filter(node=>node.type==="Class");
    for(const node of aliases){
      if(this.types.has(node.name))throw new Error("Type "+node.name+" is already declared");
      this.types.set(node.name,node.target);
    }
    for(const node of imports)await this.importModule(node);
    for(const node of functions)this.env.define(node.name,{kind:"user-function",declaration:node,closure:this.env},"function");

    const classNodes=new Map();
    for(const node of classes){
      if(classNodes.has(node.name))throw new Error("Class "+node.name+" is already declared");
      classNodes.set(node.name,node);
    }
    const state=new Map();
    const createClass=name=>{
      const status=state.get(name)??0;
      if(status===2)return this.env.get(name);
      if(status===1)throw new Error("Circular class inheritance involving "+name);
      const node=classNodes.get(name);
      if(!node)throw new Error("Unknown class "+name);
      if(this.types.has(name))throw new Error("Type "+name+" is already declared");
      state.set(name,1);
      let parent=null;
      if(node.parent){
        parent=classNodes.has(node.parent)?createClass(node.parent):this.env.get(node.parent);
        if(parent?.kind!=="class")throw new Error("Parent "+node.parent+" is not a class");
      }
      const methods=new Map();
      for(const method of node.methods){
        if(methods.has(method.name))throw new Error("Duplicate method "+method.name);
        methods.set(method.name,{kind:"user-function",declaration:method,closure:this.env});
      }
      const klass={kind:"class",name:node.name,parent,methods,closure:this.env};
      for(const method of methods.values())method.ownerClass=klass;
      this.env.define(node.name,klass,node.name);
      this.types.set(node.name,{classType:node.name,parent:parent?.name??null});
      state.set(name,2);
      return klass;
    };
    for(const node of classes)createClass(node.name);
    // Resolve aliases only after all top-level class names are available.
    this.validateTypeAliasCycles();
    for(const node of aliases)this.validateTypeAnnotation(node.target);
  }
  getDebugState(){return this.debuggerSession?.getState?.()??null;}
  async evaluateDebugExpression(source){
    if(typeof source!=="string"||!source.trim())throw new TypeError("A debugger expression is required");
    const body=new Parser(new Lexer("speak "+source).scan()).parse().body;
    if(body.length!==1||body[0].type!=="Speak")throw new Error("Expected one expression");
    const evaluator=new Interpreter(this.output,{
      env:this.env,baseDir:this.baseDir,projectDir:this.projectDir,dependencies:this.dependencies,
      sourceFile:this.sourceFile,collectionConstraints:this.collectionConstraints
    });
    evaluator.types=new Map(this.types);
    evaluator.genericBindings=new Map(this.genericBindings);
    return await evaluator.evaluate(body[0].value);
  }
  _debugScopeChain(environment=this.env){
    const scopes=[];let current=environment;
    while(current){scopes.unshift(current);current=current.parent??null;}
    return scopes;
  }
  _debugContext(position=null){
    if(this.callStack.length){
      const stack=this.callStack.map((frame,index)=>{
        const location=index===this.callStack.length-1?position:{
          filePath:frame.sourceFile??this.sourceFile,
          line:frame.callSite?.line??frame.declarationLine??position?.line??1,
          column:frame.callSite?.column??position?.column??1
        };
        return {id:frame.debugId??`interpreter-frame-${index+1}`,name:frame.name??"<anonymous>",location,scopes:this._debugScopeChain(frame.environment??this.env)};
      });
      return {stack};
    }
    return {scopes:this._debugScopeChain(this.env)};
  }
  async _notifyDebugger(event){
    if(!this.debuggerSession)return null;
    const context=this._debugContext({filePath:event.filePath,line:event.line,column:event.column});
    context.runtime=this;
    context.evaluateCondition=expression=>this.evaluateDebugExpression(expression);
    const state=await this.debuggerSession.onExecutionEvent(event,context);
    if(state?.status==="paused")await this.debuggerSession.waitForResume?.();
    return state;
  }
  async _captureDebuggerError(error){
    if(!this.debuggerSession||this.debuggerSession.getState().status==="terminated"||error?.name==="AbortError"||!error||typeof error!=="object"||this.debuggerErrorSeen.has(error))return null;
    this.debuggerErrorSeen.add(error);
    const location=this.lastLocation??{};
    const event={step:this.steps,node:"Error",filePath:this.sourceFile,line:location.line??null,column:location.column??null,callDepth:this.budget.callDepth,callStack:this.callStack.map(frame=>({name:frame.name,sourceFile:frame.sourceFile,declarationLine:frame.declarationLine,callSite:frame.callSite}))};
    const state=this.debuggerSession.stopOnError(error,event,this._debugContext({filePath:event.filePath,line:event.line,column:event.column}));
    if(state?.status==="paused")await this.debuggerSession.waitForResume?.();
    return state;
  }
  async run(program){
    try{
      throwIfAborted(this.signal);
      await this.prepareTopLevelDeclarations(program);
      const declarations=new Set((program.body??[]).filter(node=>["Function","Class","TypeAlias","Import"].includes(node.type)));
      for(const statement of program.body??[])if(!declarations.has(statement))await this.execute(statement);
      if(this.debuggerSession)this.debuggerSession.terminate(0);
      return this.env;
    }
    catch(error){
      await this._captureDebuggerError(error);
      if(this.sourceFile&&!error.astDiagnostic){
        const location=this.lastLocation?":"+this.lastLocation.line+":"+this.lastLocation.column:"";
        error.message=this.sourceFile+location+": "+error.message;error.astDiagnostic=true;
      }
      throw error;
    }
  }
  async tick(node){
    if(this.cancellationMaskDepth===0)throwIfAborted(this.signal);
    this.budget.steps++;this.steps=this.budget.steps;if(this.budget.steps>this.budget.maxSteps)throw new Error("ASTRA: execution-step limit exceeded");
    const line=Number.isInteger(node?.line)?node.line:(this.lastLocation?.line??null);
    const column=Number.isInteger(node?.column)?node.column:(line===this.lastLocation?.line?(this.lastLocation?.column??1):1);
    if(Number.isInteger(line))this.lastLocation={line,column};
    const event={step:this.steps,node:node.type,filePath:this.sourceFile,line,column,callDepth:this.budget.callDepth,nodeDepth:this.debugNodeDepth,callStack:this.callStack.map(frame=>({name:frame.name,sourceFile:frame.sourceFile,declarationLine:frame.declarationLine,callSite:frame.callSite}))};if(this.trace)this.trace(event);if(this.debuggerSession&&!this.suppressDebugger)await this._notifyDebugger(event);if(this.debugger&&!this.suppressDebugger)await this.debugger(event,this);
  }
  async execute(node){
    const previousDepth=this.debugNodeDepth;this.debugNodeDepth=previousDepth+1;
    try{return await this.executeNode(node);}finally{this.debugNodeDepth=previousDepth;}
  }
  async executeNode(node){
    await this.tick(node);
    switch(node.type){
      case "Declare":{const v=await this.evaluate(node.value);this.checkType(v,node.annotation);this.env.define(node.name,v,node.annotation,node.constant===true);break;}
      case "Speak":this.output(await this.evaluate(node.value));break;
      case "AssignTarget":{const v=await this.evaluate(node.value);await this.assignTarget(node.target,node.op,v);break;}
      case "If":{const scope=new Environment(this.env),old=this.env;this.env=scope;try{const branch=this.truthy(await this.evaluate(node.test))?node.consequent:node.alternate;for(const s of branch)await this.execute(s);}finally{this.env=old;}break;}
      case "While":{let guard=0;while(this.truthy(await this.evaluate(node.test))){if(++guard>50000)throw new Error("ASTRA: loop iteration limit exceeded");const old=this.env;this.env=new Environment(old);this.loopDepth++;try{for(const s of node.body)await this.execute(s);}catch(e){if(e instanceof BreakSignal)break;if(e instanceof ContinueSignal)continue;throw e;}finally{this.loopDepth--;this.env=old;}}break;}
      case "For":{const iterable=await this.evaluate(node.iterable);const values=iterable instanceof Map?Array.from(iterable.keys()):Array.isArray(iterable)||typeof iterable==="string"?iterable:null;if(!values)throw new Error("for requires an array, string, or map");if(values.length>50000)throw new Error("ASTRA: loop iteration limit exceeded");const old=this.env,scope=new Environment(old);this.env=scope;try{scope.define(node.name,null);for(const item of values){scope.assign(node.name,item);const iteration=new Environment(scope),prev=this.env;this.env=iteration;this.loopDepth++;try{for(const s of node.body)await this.execute(s);}catch(e){if(e instanceof BreakSignal)break;if(e instanceof ContinueSignal)continue;throw e;}finally{this.loopDepth--;this.env=prev;}}}finally{this.env=old;}break;}
      case "Function":this.env.define(node.name,{kind:"user-function",declaration:node,closure:this.env},"function");break;
      case "Class":{if(this.types.has(node.name))throw new Error("Type "+node.name+" is already declared");const parent=node.parent?this.env.get(node.parent):null;if(parent&&parent.kind!=="class")throw new Error("Parent "+node.parent+" is not a class");const methods=new Map();for(const m of node.methods){if(methods.has(m.name))throw new Error("Duplicate method "+m.name);methods.set(m.name,{kind:"user-function",declaration:m,closure:this.env});}const klass={kind:"class",name:node.name,parent,methods,closure:this.env};for(const method of methods.values())method.ownerClass=klass;this.env.define(node.name,klass,node.name);this.types.set(node.name,{classType:node.name,parent:parent?.name??null});break;}
      case "Return":if(this.functionDepth===0)throw new Error("return used outside a function");throw new ReturnSignal(await this.evaluate(node.value));
      case "Throw":throw new AstraThrown(await this.evaluate(node.value));
      case "Break":if(this.loopDepth===0)throw new Error(this.functionDepth?"Loop control cannot cross a function boundary":"break used outside a loop");throw new BreakSignal();
      case "Continue":if(this.loopDepth===0)throw new Error(this.functionDepth?"Loop control cannot cross a function boundary":"continue used outside a loop");throw new ContinueSignal();
      case "Try":await this.executeTry(node);break;
      case "TypeAlias":if(this.types.has(node.name))throw new Error("Type "+node.name+" is already declared");this.validateTypeAnnotation(node.target);this.types.set(node.name,this.types.get(node.target)??node.target);this.validateTypeAliasCycles();break;
      case "Import":await this.importModule(node);break;
      case "ExpressionStatement":await this.evaluate(node.expression);break;
      default:throw new Error("Unknown ASTRA statement: "+node.type);
    }
  }
  async executeTry(node){
    let pending=null,cancellationMasked=false;
    try{for(const s of node.body)await this.execute(s);}catch(error){
      if(isControl(error))pending=error;
      else if(error?.name==="AbortError"){pending=error;cancellationMasked=true;this.cancellationMaskDepth++;}
      else if(node.handler){const caught=error instanceof AstraThrown?error.value:String(error?.message??error);const scope=new Environment(this.env),old=this.env;scope.define(node.handler.name,caught);this.env=scope;try{for(const s of node.handler.body)await this.execute(s);}catch(next){pending=next;}finally{this.env=old;}}
      else pending=error;
    }
    try{for(const s of node.finalizer)await this.execute(s);}catch(error){pending=error;}
    finally{if(cancellationMasked)this.cancellationMaskDepth--;}
    if(pending)throw pending;
  }
  async evaluate(node){
    const previousDepth=this.debugNodeDepth;this.debugNodeDepth=previousDepth+1;
    try{return await this.evaluateNode(node);}finally{this.debugNodeDepth=previousDepth;}
  }
  async evaluateNode(node){
    await this.tick(node);
    switch(node.type){
      case "Literal":return node.value;
      case "Variable":return this.env.get(node.name);
      case "Super":{const parent=this.env.get("super");if(parent?.kind!=="super")throw new Error("super is only available in a derived-class method");return parent;}
      case "Await":{const v=await this.evaluate(node.value);if(v?.kind==="task")return await v.promise;if(v?.kind==="resolved")return v.value;return v;}
      case "Unary":{const v=await this.evaluate(node.value);if(node.op==="-")return -this.number(v);if(node.op==="+")return this.number(v);return !this.truthy(v);}
      case "Binary":{
        if(node.op==="and"){
          const left=this.truthy(await this.evaluate(node.left));
          return left?this.truthy(await this.evaluate(node.right)):false;
        }
        if(node.op==="or"){
          const left=this.truthy(await this.evaluate(node.left));
          return left?true:this.truthy(await this.evaluate(node.right));
        }
        return this.binary(node.op,await this.evaluate(node.left),await this.evaluate(node.right));
      }
      case "Array":{const out=[];for(const e of node.elements)out.push(await this.evaluate(e));return out;}
      case "Map":{const out=new Map();for(const entry of node.entries)out.set(await this.evaluate(entry.key),await this.evaluate(entry.value));return out;}
      case "Index":{const obj=await this.evaluate(node.object),i=await this.evaluate(node.index);if(obj instanceof Map){if(!obj.has(i))throw new Error("Map key not found: "+String(i));return obj.get(i);}if(!Array.isArray(obj)&&typeof obj!=="string")throw new Error("Indexing requires an array, map, or string");if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("Index out of range");return obj[i];}
      case "Member":return this.getMember(await this.evaluate(node.object),node.property);
      case "Call":{const callee=await this.evaluate(node.callee),args=[];for(const a of node.args)args.push(await this.evaluate(a));const asyncCall=(callee?.kind==="user-function"&&callee.declaration.async)||(callee?.kind==="bound-method"&&callee.fn.declaration.async)||(callee?.kind==="async-native-function");if(asyncCall){const receiver=callee.kind==="bound-method"?callee.receiver:null,fn=callee.kind==="bound-method"?callee.fn:callee;if(callee.kind==="async-native-function")return{kind:"task",promise:observeTask(Promise.resolve().then(()=>this.call(callee,args)))};return{kind:"task",promise:observeTask(this.invokeAsync(fn,args,receiver))};}return await this.call(callee,args);}
      default:throw new Error("Unknown ASTRA expression: "+node.type);
    }
  }
  getMethod(klass,key){for(let k=klass;k;k=k.parent){const method=k.methods.get(key);if(method)return method;}return null;}
  getMember(obj,key){
    if(obj?.kind==="module"){if(!Object.hasOwn(obj.exports,key))throw new Error("Module has no export '"+key+"'");return obj.exports[key];}
    if(obj?.kind==="super"){const method=this.getMethod(obj.klass,key);if(!method)throw new Error("Parent class has no method '"+key+"'");return{kind:"bound-method",fn:method,receiver:obj.receiver};}
    if(obj?.kind==="instance"){if(obj.fields.has(key))return obj.fields.get(key);const method=this.getMethod(obj.klass,key);if(method)return{kind:"bound-method",fn:method,receiver:obj};throw new Error("Class '"+obj.klass.name+"' has no member '"+key+"'");}
    if(obj instanceof Map){
      if(key==="size"||key==="length")return obj.size;
      const methods={
        get:{min:1,max:1,fn:a=>obj.has(a[0])?obj.get(a[0]):null},
        set:{min:2,max:2,fn:a=>{this.checkCollectionMutation(obj,a[0],a[1]);obj.set(a[0],a[1]);return obj;}},
        has:{min:1,max:1,fn:a=>obj.has(a[0])},
        delete:{min:1,max:1,fn:a=>obj.delete(a[0])},
        keys:{min:0,max:0,fn:()=>Array.from(obj.keys())},
        values:{min:0,max:0,fn:()=>Array.from(obj.values())},
        entries:{min:0,max:0,fn:()=>Array.from(obj.entries())}
      };
      if(methods[key])return{kind:"native-function",name:"map."+key,...methods[key]};
    }
    if(Array.isArray(obj)){
      if(key==="length")return obj.length;
      const methods={push:{min:1,max:1,fn:a=>{this.checkCollectionMutation(obj,null,a[0]);obj.push(a[0]);return obj.length;}},pop:{min:0,max:0,fn:()=>obj.length?obj.pop():null},includes:{min:1,max:1,fn:a=>obj.includes(a[0])},join:{min:0,max:1,fn:a=>obj.join(a[0]??",")},slice:{min:0,max:2,fn:a=>obj.slice(a[0]??0,a[1])}};
      if(methods[key])return{kind:"native-function",name:"array."+key,...methods[key]};
    }
    if(typeof obj==="string"){
      if(key==="length")return obj.length;
      const methods={upper:{min:0,max:0,fn:()=>obj.toUpperCase()},lower:{min:0,max:0,fn:()=>obj.toLowerCase()},trim:{min:0,max:0,fn:()=>obj.trim()},includes:{min:1,max:1,fn:a=>obj.includes(String(a[0]))},split:{min:0,max:1,fn:a=>obj.split(a[0]??"")},replace:{min:2,max:2,fn:a=>obj.replaceAll(String(a[0]),String(a[1]))}};
      if(methods[key])return{kind:"native-function",name:"string."+key,...methods[key]};
    }
    throw new Error("Cannot read property '"+key+"' from this value");
  }
  async assignTarget(target,op,value){
    if(target.type==="Variable"){const old=this.env.get(target.name),v=op==="="?value:this.binary(op[0],old,value);this.checkType(v,this.env.typeOf(target.name));this.env.assign(target.name,v);return;}
    if(target.type==="Index"){
      const obj=await this.evaluate(target.object),i=await this.evaluate(target.index);
      if(obj instanceof Map){this.checkCollectionMutation(obj,i,value);obj.set(i,value);return;}
      if(!Array.isArray(obj))throw new Error("Index assignment requires an array or map");
      if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("Array index out of range");
      const next=op==="="?value:this.binary(op[0],obj[i],value);
      this.checkCollectionMutation(obj,null,next);obj[i]=next;return;
    }
    if(target.type==="Member"){const obj=await this.evaluate(target.object);if(obj?.kind!=="instance")throw new Error("Only instances have assignable fields");const old=obj.fields.get(target.property);obj.fields.set(target.property,op==="="?value:this.binary(op[0],old,value));return;}
    throw new Error("Invalid assignment target");
  }
  async call(fn,args){
    if(fn?.kind==="native-function"){if(args.length<fn.min||args.length>fn.max)throw new Error(fn.name+" expects "+(fn.min===fn.max?fn.min:fn.min+"-"+fn.max)+" argument(s)");return fn.fn(args);}
    if(fn?.kind==="async-native-function"){if(args.length<fn.min||args.length>fn.max)throw new Error(fn.name+" received an invalid argument count");return fn.fn(args);}
    if(fn?.kind==="bound-method")return this.callUser(fn.fn,args,fn.receiver);
    if(fn?.kind==="user-function")return this.callUser(fn,args);
    if(fn?.kind==="class"){
      const instance={kind:"instance",klass:fn,fields:new Map()};const init=this.getMethod(fn,"init");
      if(init)await this.callUser(init,args,instance);else if(args.length)throw new Error("Class '"+fn.name+"' takes no arguments");return instance;
    }
    throw new Error("Value is not callable");
  }
  async invokeAsync(fn,args,receiver=null){
    const isolated=new Interpreter(this.output,{baseDir:this.baseDir,projectDir:this.projectDir,dependencies:this.dependencies,moduleCache:this.moduleCache,trace:this.trace,debugger:this.debugger,debuggerSession:this.debuggerSession,debuggerErrorSeen:this.debuggerErrorSeen,sourceFile:this.sourceFile,callStack:[...this.callStack],budget:this.budget,signal:this.cancellationMaskDepth>0?null:this.signal,collectionConstraints:this.collectionConstraints});
    isolated.types=new Map(this.types);
    isolated.genericBindings=new Map(this.genericBindings);
    return await isolated.callUser(fn,args,receiver);
  }
  inferGeneric(pattern,value,bindings,generics=new Set()){
    if(typeof pattern!=="string")return;
    const union=splitUnionTypes(pattern);
    const actual=value?.kind==="instance"?value.klass.name:value instanceof Map?"Map":Array.isArray(value)?"array":value===null?"null":typeof value;
    if(union.length>1){
      const concrete=union.find(part=>{
        if(generics.has(part))return false;
        if(part===actual)return true;
        const alias=this.types.get(part);
        if(typeof alias==="string"&&alias!==part)return splitUnionTypes(alias).some(member=>member===actual);
        return false;
      });
      const selected=concrete??union.find(part=>generics.has(part));
      if(selected)this.inferGeneric(selected,value,bindings,generics);
      return;
    }
    const match=pattern.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:<(.+)>)?$/);
    if(!match)return;
    const name=match[1],inner=match[2];
    const builtins=["number","string","boolean","null","array","list","map","function","any","task","promise","Map"];
    if(generics.has(name)){
      const previous=bindings.get(name);
      if(previous&&previous!==actual&&previous!=="any"){
        // Keep the wider existing class type when the new argument is a subclass.
        if(value?.kind==="instance"&&this.isSubclass(value.klass,previous))return;
        // Widen a previously inferred subclass when the new argument is its parent.
        const previousClass=this.env.has(previous)?this.env.get(previous):null;
        if(previousClass?.kind==="class"&&this.isSubclass(previousClass,actual)){
          bindings.set(name,actual);return;
        }
        throw new Error("Generic type "+name+" inferred as both "+previous+" and "+actual);
      }
      bindings.set(name,actual);
      return;
    }
    if(builtins.includes(name)&&inner){
      const args=splitTypeArgs(inner);
      if(name==="array"&&Array.isArray(value)&&args[0])for(const item of value)this.inferGeneric(args[0],item,bindings,generics);
      if((name==="map"||name==="Map")&&value instanceof Map&&args.length>=2)for(const [k,v] of value){this.inferGeneric(args[0],k,bindings,generics);this.inferGeneric(args[1],v,bindings,generics);}
      return;
    }
  }
  async callUser(fn,args,receiver=null){
    const d=fn.declaration,params=d.params,offset=receiver?1:0,callableParams=params.slice(offset);
    const required=callableParams.filter(p=>!p.hasDefault).length;
    if(args.length<required||args.length>callableParams.length){
      const expected=required===callableParams.length?String(required):required+"-"+callableParams.length;
      throw new Error("Function '"+d.name+"' expects "+expected+" argument(s), got "+args.length);
    }
    const local=new Environment(fn.closure);
    if(receiver){local.define("self",receiver);if(fn.ownerClass?.parent)local.define("super",{kind:"super",receiver,klass:fn.ownerClass.parent});}
    const previousBindings=this.genericBindings,newBindings=new Map(previousBindings);
    const genericNames=new Set(d.typeParams??[]);
    for(let i=offset;i<params.length;i++)if(i-offset<args.length&&params[i].annotation)this.inferGeneric(params[i].annotation,args[i-offset],newBindings,genericNames);
    const old=this.env,oldLoopDepth=this.loopDepth,oldFunctionDepth=this.functionDepth;
    if(++this.budget.callDepth>this.budget.maxCallDepth){this.budget.callDepth--;throw new Error("ASTRA: call-depth limit exceeded");}
    this.genericBindings=newBindings;this.env=local;this.loopDepth=0;this.functionDepth++;let result=null;
    const frame={name:d.name??"<anonymous>",sourceFile:this.sourceFile,declarationLine:d.line??null,callSite:this.lastLocation?{...this.lastLocation}:null,environment:local,debugId:`interpreter-frame-${this.callStack.length+1}-${this.budget.callDepth}`};
    this.callStack.push(frame);
    try{
      for(let i=offset;i<params.length;i++){
        const p=params[i],argIndex=i-offset;
        const value=argIndex<args.length?args[argIndex]:await this.evaluate(p.defaultValue);
        this.checkType(value,p.annotation);local.define(p.name,value,p.annotation);
      }
      for(const s of d.body)await this.execute(s);
    }catch(e){
      if(e instanceof ReturnSignal)result=e.value;
      else if(e instanceof BreakSignal||e instanceof ContinueSignal){const error=new Error("Loop control cannot cross a function boundary");await this._captureDebuggerError(error);throw error;}
      else{await this._captureDebuggerError(e);throw e;}
    }finally{
      this.env=old;this.loopDepth=oldLoopDepth;this.functionDepth=oldFunctionDepth;this.genericBindings=previousBindings;this.budget.callDepth--;
      const frameIndex=this.callStack.lastIndexOf(frame);if(frameIndex>=0)this.callStack.splice(frameIndex,1);
    }
    this.genericBindings=newBindings;
    try{if(d.returnType)this.checkType(result,d.returnType);}finally{this.genericBindings=previousBindings;}
    return result;
  }
  async importModule(node){
    if(this.env.has(node.name))throw new Error("'"+node.name+"' is already declared");
    const standard=this.standardModule(node.source);if(standard){this.env.define(node.name,standard);return;}
    const dependency=this.dependencies[node.source];
    let path;
    if(dependency){
      const packageRoot=resolve(this.projectDir,dependency.path);
      path=resolve(packageRoot,dependency.entry);
      if(!isWithin(resolve(this.projectDir,"packages"),packageRoot)||!isWithin(packageRoot,path))throw new Error("Package import escapes packages directory: "+node.source);
    }else{
      if(isAbsolute(node.source)||/^[A-Za-z]:/.test(node.source))throw new Error("Absolute module paths are not allowed");
      path=resolve(this.baseDir,node.source);
      if(!isWithin(this.projectDir,path))throw new Error("Module import escapes project directory: "+node.source);
    }
    const projectReal=realpathSync(this.projectDir);
    const realPath=realpathSync(path);
    if(dependency){
      const packagesPath=resolve(this.projectDir,"packages");
      const packagesInfo=lstatSync(packagesPath);
      if(packagesInfo.isSymbolicLink())throw new Error("Package directory cannot be a symbolic link");
      const realPackages=realpathSync(packagesPath);
      const realPackageRoot=realpathSync(resolve(this.projectDir,dependency.path));
      if(!isWithin(projectReal,realPackages)||!isWithin(realPackages,realPackageRoot)||!isWithin(realPackageRoot,realPath))throw new Error("Package module resolves outside its real project package boundary: "+node.source);
    }else if(!isWithin(projectReal,realPath)){
      throw new Error("Module resolves outside the real project directory: "+node.source);
    }
    path=realPath;
    let mod=this.moduleCache.get(path);
    if(mod&&this.loadingModules.has(path))throw new Error("Circular module import detected: "+node.source);
    if(!mod){
      mod={kind:"module",exports:{},types:{}};
      this.moduleCache.set(path,mod);this.loadingModules.add(path);
      try{
        const source=readFileSync(path,"utf8"),program=new Parser(new Lexer(source).scan()).parse();
        const child=new Interpreter(this.output,{baseDir:dirname(path),projectDir:this.projectDir,dependencies:this.dependencies,moduleCache:this.moduleCache,loadingModules:this.loadingModules,sourceFile:path,debuggerSession:this.debuggerSession,budget:this.budget,signal:this.cancellationMaskDepth>0?null:this.signal,collectionConstraints:this.collectionConstraints});
        for(const statement of program.body){await child.execute(statement);if(statement.exported){if(["Declare","Function","Class"].includes(statement.type))mod.exports[statement.name]=child.env.get(statement.name);if(["Class","TypeAlias"].includes(statement.type))mod.types[statement.name]=child.types.get(statement.name);}}
      }catch(error){this.moduleCache.delete(path);throw error;}
      finally{this.loadingModules.delete(path);}
    }
    for(const [typeName,typeValue] of Object.entries(mod.types??{})){if(this.types.has(typeName))throw new Error("Imported type '"+typeName+"' conflicts with an existing type");this.types.set(typeName,typeValue);}
    this.env.define(node.name,mod);
  }
  standardModule(source){
    const mod={kind:"module",exports:{}},native=(name,min,max,fn)=>({kind:"native-function",name:source+"."+name,min,max,fn}),add=(name,min,max,fn)=>mod.exports[name]=native(name,min,max,fn);
    if(source==="std/math"){for(const [n,f] of Object.entries({abs:Math.abs,floor:Math.floor,ceil:Math.ceil,round:Math.round,sqrt:Math.sqrt,sin:Math.sin,cos:Math.cos,tan:Math.tan,log:Math.log,exp:Math.exp}))add(n,1,1,a=>f(this.number(a[0])));for(const [n,f] of Object.entries({min:Math.min,max:Math.max,pow:Math.pow}))add(n,2,2,a=>f(...a.map(v=>this.number(v))));mod.exports.PI=Math.PI;mod.exports.E=Math.E;return mod;}
    if(source==="std/text"){add("length",1,1,a=>String(a[0]).length);add("upper",1,1,a=>String(a[0]).toUpperCase());add("lower",1,1,a=>String(a[0]).toLowerCase());add("trim",1,1,a=>String(a[0]).trim());add("contains",2,2,a=>String(a[0]).includes(String(a[1])));add("split",2,2,a=>String(a[0]).split(String(a[1])));add("join",2,2,a=>{if(!Array.isArray(a[0]))throw new Error("text.join expects an array");return a[0].join(String(a[1]));});return mod;}
    if(source==="std/array"){add("length",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.length expects an array");return a[0].length;});add("push",2,2,a=>{if(!Array.isArray(a[0]))throw new Error("array.push expects an array");this.checkCollectionMutation(a[0],null,a[1]);a[0].push(a[1]);return a[0].length;});add("pop",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.pop expects an array");return a[0].pop();});add("sort",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.sort expects an array");return [...a[0]].sort((x,y)=>typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y)));});add("reverse",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.reverse expects an array");return [...a[0]].reverse();});return mod;}
    if(source==="std/random"){return{kind:"module",exports:{random:{kind:"native-function",name:"random",min:0,max:0,fn:()=>Math.random()},integer:{kind:"native-function",name:"integer",min:2,max:2,fn:a=>{const min=this.number(a[0]),max=this.number(a[1]);if(!Number.isInteger(min)||!Number.isInteger(max)||max<min)throw new Error("random.integer expects integer min <= max");return Math.floor(Math.random()*(max-min+1))+min;}}}};}
    if(source==="std/json"){
      const toAstra=value=>{
        if(Array.isArray(value))return value.map(toAstra);
        if(value&&typeof value==="object")return new Map(Object.entries(value).map(([key,item])=>[key,toAstra(item)]));
        if(typeof value==="number"&&!Number.isFinite(value))throw new Error("json.parse produced a non-finite number");
        return value;
      };
      const fromAstra=(value,seen=new WeakSet())=>{
        if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number")return value;
        if(Array.isArray(value)){
          if(seen.has(value))throw new Error("json.stringify does not support circular values");
          seen.add(value);const out=value.map(item=>fromAstra(item,seen));seen.delete(value);return out;
        }
        if(value instanceof Map){
          if(seen.has(value))throw new Error("json.stringify does not support circular values");
          seen.add(value);const out=Object.create(null);
          for(const [key,item] of value){if(typeof key!=="string")throw new Error("json.stringify requires string map keys");out[key]=fromAstra(item,seen);}
          seen.delete(value);return out;
        }
        throw new Error("json.stringify supports only JSON values, arrays, and maps");
      };
      add("parse",1,1,a=>{if(typeof a[0]!=="string")throw new Error("json.parse expects a string");return toAstra(JSON.parse(a[0]));});
      add("stringify",1,2,a=>{
        const space=a[1]??0;
        if(!(typeof space==="number"&&Number.isInteger(space)&&space>=0&&space<=10)&&!(typeof space==="string"&&space.length<=10))throw new Error("json.stringify indentation must be an integer from 0 to 10 or a string up to 10 characters");
        return JSON.stringify(fromAstra(a[0]),null,space);
      });
      return mod;
    }
    if(source==="std/sequence"){add("range",1,3,a=>{const start=a.length===1?0:this.number(a[0]),end=this.number(a.length===1?a[0]:a[1]),step=a.length===3?this.number(a[2]):1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(step)||step===0)throw new Error("range expects safe integer bounds and a non-zero safe integer step");const length=Math.max(0,Math.ceil((end-start)/step));if(length>50000)throw new Error("range length exceeds 50000");const out=[];for(let i=start;step>0?i<end:i>end;i+=step)out.push(i);return out;});return mod;}
    if(source==="std/path"){
      add("join",1,8,a=>join(...a.map(String)));
      add("resolve",1,8,a=>resolve(this.baseDir,...a.map(String)));
      add("normalize",1,1,a=>normalize(String(a[0])));
      add("basename",1,2,a=>basename(String(a[0]),a[1]===undefined?undefined:String(a[1])));
      add("dirname",1,1,a=>dirname(String(a[0])));
      add("extname",1,1,a=>extname(String(a[0])));
      add("isAbsolute",1,1,a=>isAbsolute(String(a[0])));
      add("relative",2,2,a=>relative(String(a[0]),String(a[1])));
      return mod;
    }
    if(source==="std/time"){
      add("now",0,0,()=>Date.now());
      add("unix",0,0,()=>Math.floor(Date.now()/1000));
      add("iso",0,1,a=>{const date=new Date(a.length?this.number(a[0]):Date.now());if(!Number.isFinite(date.getTime()))throw new Error("time.iso received an invalid timestamp");return date.toISOString();});
      add("parse",1,1,a=>{const value=Date.parse(String(a[0]));if(!Number.isFinite(value))throw new Error("time.parse received an invalid date string");return value;});
      return mod;
    }
    if(source==="std/csv"){
      add("parse",1,2,a=>parseCSV(a[0],a[1]??","));
      add("stringify",1,2,a=>stringifyCSV(a[0],a[1]??","));
      return mod;
    }
    if(source==="std/fs"){
      const file=a=>resolveProjectFile(this.projectDir,this.baseDir,a,true);
      add("readText",1,1,a=>readFileSync(file(a[0]),"utf8"));
      add("writeText",2,2,a=>{const target=resolveProjectFile(this.projectDir,this.baseDir,a[0],false);writeFileSync(target,String(a[1]),"utf8");return null;});
      add("exists",1,1,a=>existsSync(resolveProjectFile(this.projectDir,this.baseDir,a[0],false)));
      add("list",1,1,a=>readdirSync(file(a[0])).sort());
      return mod;
    }
    if(source==="std/http"){
      const asyncAdd=(name,min,max,fn)=>mod.exports[name]={kind:"async-native-function",name:"http."+name,min,max,fn};
      asyncAdd("get",1,2,a=>httpRequest(a[0],"GET",null,"text/plain",a[1]??10000));
      asyncAdd("post",2,4,a=>httpRequest(a[0],"POST",a[1],a[2]??"text/plain",a[3]??10000));
      return mod;
    }
    if(source==="std/test"){
      const format=value=>inspect(value,{depth:4,colors:false,breakLength:100});
      add("assert",1,2,a=>{if(!this.truthy(a[0]))throw new Error(a[1]===undefined?"Assertion failed":String(a[1]));return true;});
      add("equal",2,3,a=>{if(!Object.is(a[0],a[1]))throw new Error(a[2]===undefined?"Expected "+format(a[0])+" to equal "+format(a[1]):String(a[2]));return true;});
      add("notEqual",2,3,a=>{if(Object.is(a[0],a[1]))throw new Error(a[2]===undefined?"Expected values to differ, both were "+format(a[0]):String(a[2]));return true;});
      add("deepEqual",2,3,a=>{if(!isDeepStrictEqual(a[0],a[1]))throw new Error(a[2]===undefined?"Expected deep equality: "+format(a[0])+" vs "+format(a[1]):String(a[2]));return true;});
      add("contains",2,3,a=>{
        const [container,item,message]=a;
        const found=typeof container==="string"?container.includes(String(item)):Array.isArray(container)?container.includes(item):container instanceof Map?container.has(item):false;
        if(!found)throw new Error(message===undefined?"Expected container to include "+format(item):String(message));
        return true;
      });
      add("fail",0,1,a=>{throw new Error(a.length?String(a[0]):"Explicit test failure");});
      return mod;
    }
    if(source==="std/async"){return{kind:"module",exports:{sleep:{kind:"async-native-function",name:"async.sleep",min:1,max:1,fn:a=>new Promise(resolve=>setTimeout(resolve,Math.max(0,Math.min(30000,this.number(a[0])))))},resolve:{kind:"async-native-function",name:"async.resolve",min:1,max:1,fn:a=>Promise.resolve(a[0])}}};}
    return null;
  }
  checkCollectionMutation(value,key,item){
    for(const constraint of this.collectionConstraints.get(value)??[]){
      if(constraint.kind==="array")this.checkType(item,constraint.itemType);
      else if(constraint.kind==="map"){
        this.checkType(key,constraint.keyType);
        this.checkType(item,constraint.valueType);
      }
    }
  }
  resolveCollectionType(annotation,seen=new Set()){
    if(typeof annotation!=="string"||seen.has(annotation))return annotation;
    seen.add(annotation);
    if(this.genericBindings.has(annotation))return this.resolveCollectionType(this.genericBindings.get(annotation),seen);
    const union=splitUnionTypes(annotation);
    if(union.length>1)return union.map(part=>this.resolveCollectionType(part,new Set(seen))).join(" | ");
    const alias=this.types.get(annotation);
    if(typeof alias==="string"&&alias!==annotation)return this.resolveCollectionType(alias,seen);
    const match=annotation.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(!match)return annotation;
    return match[1]+"<"+splitTypeArgs(match[2]).map(part=>this.resolveCollectionType(part,new Set(seen))).join(",")+">";
  }
  rememberCollectionConstraint(value,constraint){
    constraint=constraint.kind==="array"?{...constraint,itemType:this.resolveCollectionType(constraint.itemType)}:{...constraint,keyType:this.resolveCollectionType(constraint.keyType),valueType:this.resolveCollectionType(constraint.valueType)};
    const constraints=this.collectionConstraints.get(value)??[];
    const signature=JSON.stringify(constraint);
    if(!constraints.some(item=>JSON.stringify(item)===signature)){
      constraints.push(constraint);this.collectionConstraints.set(value,constraints);
    }
  }
  validateTypeAliasCycles(){
    const builtins=new Set(["number","string","boolean","null","array","list","map","Map","function","any","task","promise"]);
    const aliases=new Set([...this.types].filter(([name,value])=>!builtins.has(name)&&typeof value==="string").map(([name])=>name));
    const state=new Map();
    const visitType=type=>{
      if(typeof type!=="string")return;
      const union=splitUnionTypes(type);
      if(union.length>1){for(const part of union)visitType(part);return;}
      const match=type.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:<(.+)>)?$/);
      if(!match)return;
      if(aliases.has(match[1]))visitAlias(match[1]);
      if(match[2])for(const part of splitTypeArgs(match[2]))visitType(part);
    };
    const visitAlias=name=>{
      const status=state.get(name)??0;
      if(status===2)return;
      if(status===1)throw new Error("Circular type alias involving "+name);
      state.set(name,1);
      visitType(this.types.get(name));
      state.set(name,2);
    };
    for(const name of aliases)visitAlias(name);
  }
  validateTypeAnnotation(annotation){
    if(typeof annotation!=="string"||!annotation)throw new Error("Invalid type annotation");
    const union=splitUnionTypes(annotation);
    if(union.length>1){if(union.some(part=>!part)||new Set(union).size!==union.length)throw new Error("Invalid or duplicate union member in "+annotation);for(const part of union)this.validateTypeAnnotation(part);return;}
    const match=annotation.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:<(.+)>)?$/);
    if(!match)throw new Error("Invalid type annotation "+annotation);
    const base=match[1],generic=match[2],builtins=["number","string","boolean","null","array","list","map","Map","function","any","task","promise"];
    if(!builtins.includes(base)&&!this.types.has(base))throw new Error("Unknown type "+base);
    if(generic){
      const args=splitTypeArgs(generic);
      if((base==="array"||base==="list"||base==="task"||base==="promise")&&args.length!==1)throw new Error(base+" expects one type argument");
      if((base==="map"||base==="Map")&&args.length!==2)throw new Error(base+" expects two type arguments");
      for(const arg of args)this.validateTypeAnnotation(arg);
    }
  }
  checkType(value,annotation,validateOnly=false){
    if(!annotation)return;
    if(this.genericBindings.has(annotation))return this.checkType(value,this.genericBindings.get(annotation),validateOnly);
    const union=typeof annotation==="string"?splitUnionTypes(annotation):[];
    if(union.length>1){
      let selected=null,matched=false;
      for(const member of union){try{this.checkType(value,member,true);selected=member;matched=true;break;}catch{}}
      if(!matched)throw new Error("Type error: expected "+annotation);
      return this.checkType(value,selected,validateOnly);
    }
    const match=typeof annotation==="string"?annotation.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/):null;
    if(match){
      const base=match[1].toLowerCase(),args=splitTypeArgs(match[2]);
      if(base==="array"||base==="list"){
        if(!Array.isArray(value))throw new Error("Type error: expected "+annotation);
        if(!validateOnly)this.rememberCollectionConstraint(value,{kind:"array",itemType:args[0]});
        for(const item of value)this.checkType(item,args[0],validateOnly);return;
      }
      if(base==="map"){
        if(!(value instanceof Map))throw new Error("Type error: expected "+annotation);
        if(!validateOnly)this.rememberCollectionConstraint(value,{kind:"map",keyType:args[0],valueType:args[1]??"any"});
        for(const [key,item] of value){this.checkType(key,args[0],validateOnly);this.checkType(item,args[1]??"any",validateOnly);}return;
      }
      if(base==="task"||base==="promise"){
        if(value?.kind!=="task")throw new Error("Type error: expected "+annotation);return;
      }
      throw new Error("Unsupported generic type "+base);
    }
    const expected=this.types.get(annotation);
    if(expected===undefined)throw new Error("Unknown type "+annotation);
    if(expected&&typeof expected==="object"&&expected.classType){
      if(value?.kind!=="instance"||!this.isSubclass(value.klass,expected.classType))throw new Error("Type error: expected "+annotation);return;
    }
    if(typeof expected==="string"&&expected!==annotation)return this.checkType(value,expected,validateOnly);
    const actual=value instanceof Map?"map":Array.isArray(value)?"array":value?.kind==="task"?"task":value===null?"null":typeof value==="boolean"?"boolean":typeof value==="number"?"number":typeof value==="string"?"string":value?.kind?.includes("function")?"function":value?.kind==="instance"?"object":"object";
    if(actual==="number"&&!Number.isFinite(value))throw new Error("Type error: number must be finite");
    if(expected!=="any"&&actual!==expected)throw new Error("Type error: expected "+annotation+", got "+actual);
  }
  isSubclass(klass,name){for(let k=klass;k;k=k.parent)if(k.name===name)return true;return false;}
  binary(op,a,b){
    if(op==="and")return this.truthy(a)&&this.truthy(b);if(op==="or")return this.truthy(a)||this.truthy(b);
    if(["==","!="].includes(op))return op==="=="?a===b:a!==b;
    if(["<","<=",">",">="].includes(op)){if(typeof a!==typeof b)throw new Error("Cannot compare different types");return{"<":a<b,"<=":a<=b,">":a>b,">=":a>=b}[op];}
    if(op==="+"&&(typeof a==="string"||typeof b==="string"))return String(a)+String(b);
    a=this.number(a);b=this.number(b);
    let result;
    switch(op){case "+":result=a+b;break;case "-":result=a-b;break;case "*":result=a*b;break;case "/":if(b===0)throw new Error("Division by zero");result=a/b;break;case "%":if(b===0)throw new Error("Division by zero");result=a%b;break;case "^":result=a**b;break;default:throw new Error("Unknown operator "+op);}
    if(!Number.isFinite(result))throw new Error("Arithmetic result must be finite");
    return result;
  }
  number(v){if(typeof v!=="number"||!Number.isFinite(v))throw new Error("Expected a finite number");return v;}
  truthy(v){return Boolean(v);}
}
