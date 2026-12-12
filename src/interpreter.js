import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Lexer } from "./lexer.js";
import { Parser } from "./parser.js";

class Environment {
  constructor(parent=null){this.parent=parent;this.values=new Map();this.types=new Map();}
  define(name,value,type=null){if(this.values.has(name))throw new Error(`'${name}' is already declared in this scope`);this.values.set(name,value);this.types.set(name,type);}
  has(name){return this.values.has(name)||Boolean(this.parent?.has(name));}
  get(name){if(this.values.has(name))return this.values.get(name);if(this.parent)return this.parent.get(name);throw new Error(`Unknown variable '${name}'`);}
  typeOf(name){if(this.types.has(name))return this.types.get(name);if(this.parent)return this.parent.typeOf(name);return null;}
  assign(name,value){if(this.values.has(name)){this.values.set(name,value);return;}if(this.parent){this.parent.assign(name,value);return;}throw new Error(`Unknown variable '${name}'`);}
}
class ReturnSignal extends Error{constructor(value){super("return");this.value=value;}}
class BreakSignal extends Error{constructor(){super("break");}}
class ContinueSignal extends Error{constructor(){super("continue");}}
class AstraThrown extends Error{constructor(value){super(String(value));this.name="AstraThrown";this.value=value;}}
const isControl=e=>e instanceof ReturnSignal||e instanceof BreakSignal||e instanceof ContinueSignal;

export class Interpreter {
  constructor(output=console.log,options={}){
    this.output=output;this.env=options.env??new Environment();this.steps=0;this.loopDepth=0;this.functionDepth=0;this.baseDir=options.baseDir??process.cwd();this.moduleCache=options.moduleCache??new Map();
    this.types=new Map([["number","number"],["string","string"],["boolean","boolean"],["array","array"],["function","function"],["any","any"],["null","null"],["map","map"]]);
  }
  run(program){for(const statement of program.body)this.execute(statement);return this.env;}
  tick(){if(++this.steps>250000)throw new Error("ASTRA: execution step limit exceeded");}
  execute(node){
    this.tick();
    switch(node.type){
      case "Declare":{const v=this.evaluate(node.value);this.checkType(v,node.annotation);this.env.define(node.name,v,node.annotation);break;}
      case "Speak":this.output(this.evaluate(node.value));break;
      case "AssignTarget":{const v=this.evaluate(node.value);this.assignTarget(node.target,node.op,v);break;}
      case "If":{const scope=new Environment(this.env),old=this.env;this.env=scope;try{for(const s of (this.truthy(this.evaluate(node.test))?node.consequent:node.alternate))this.execute(s);}finally{this.env=old;}break;}
      case "While":{let guard=0;while(this.truthy(this.evaluate(node.test))){if(++guard>50000)throw new Error("ASTRA: loop iteration limit exceeded");const old=this.env;this.env=new Environment(old);this.loopDepth++;try{for(const s of node.body)this.execute(s);}catch(e){if(e instanceof BreakSignal)break;if(e instanceof ContinueSignal)continue;throw e;}finally{this.loopDepth--;this.env=old;}}break;}
      case "For":{const iterable=this.evaluate(node.iterable);if(!Array.isArray(iterable)&&typeof iterable!=="string"&&!(iterable instanceof Map))throw new Error("for requires an array, string, or map");const values=iterable instanceof Map?[...iterable.keys()]:iterable;if(values.length>50000)throw new Error("ASTRA: loop iteration limit exceeded");const old=this.env,scope=new Environment(old);this.env=scope;try{scope.define(node.name,null);for(const item of values){scope.assign(node.name,item);const iteration=new Environment(scope),prev=this.env;this.env=iteration;this.loopDepth++;try{try{for(const s of node.body)this.execute(s);}catch(e){if(e instanceof BreakSignal)break;if(e instanceof ContinueSignal)continue;throw e;}}finally{this.loopDepth--;this.env=prev;}}}finally{this.env=old;}break;}
      case "Function":this.env.define(node.name,{kind:"user-function",declaration:node,closure:this.env},"function");break;
      case "Class":{
        if(this.types.has(node.name))throw new Error("Type "+node.name+" is already declared");
        const parent=node.parent?this.env.get(node.parent):null;
        if(node.parent&&parent?.kind!=="class")throw new Error("Parent class "+node.parent+" was not found");
        const methods=new Map();
        const klass={kind:"class",name:node.name,methods,parent,typeParams:node.typeParams??[],closure:this.env};
        for(const m of node.methods)methods.set(m.name,{kind:"user-function",declaration:m,closure:this.env});
        this.env.define(node.name,klass,node.name);this.types.set(node.name,{classType:node.name});break;
      }
      case "Return":if(this.functionDepth===0)throw new Error("return used outside a function");throw new ReturnSignal(this.evaluate(node.value));
      case "Throw":throw new AstraThrown(this.evaluate(node.value));
      case "Break":if(this.loopDepth===0)throw new Error(this.functionDepth>0?"Loop control cannot cross a function boundary":"break used outside a loop");throw new BreakSignal();
      case "Continue":if(this.loopDepth===0)throw new Error(this.functionDepth>0?"Loop control cannot cross a function boundary":"continue used outside a loop");throw new ContinueSignal();
      case "Try":this.executeTry(node);break;
      case "TypeAlias":if(this.types.has(node.name))throw new Error("Type "+node.name+" is already declared");if(!this.types.has(node.target))throw new Error(`Unknown base type '${node.target}'`);this.types.set(node.name,this.types.get(node.target));break;
      case "Import":this.importModule(node);break;
      case "ExpressionStatement":this.evaluate(node.expression);break;
      default:throw new Error("Unknown ASTRA statement: "+node.type);
    }
  }
  executeTry(node){
    let pending=null;
    try{for(const s of node.body)this.execute(s);}catch(error){
      if(isControl(error))pending=error;
      else if(error instanceof AstraThrown){if(node.handler){const scope=new Environment(this.env);scope.define(node.handler.name,error.value);const old=this.env;this.env=scope;try{for(const s of node.handler.body)this.execute(s);}catch(caught){pending=caught;}finally{this.env=old;}}else pending=error;}
      else if(node.handler){const scope=new Environment(this.env);scope.define(node.handler.name,String(error?.message??error));const old=this.env;this.env=scope;try{for(const s of node.handler.body)this.execute(s);}catch(caught){pending=caught;}finally{this.env=old;}}
      else pending=error;
    }
    try{for(const s of node.finalizer)this.execute(s);}catch(error){pending=error;}
    if(pending)throw pending;
  }
  evaluate(node){
    this.tick();
    switch(node.type){
      case "Literal":return node.value;
      case "Variable":return this.env.get(node.name);
      case "Unary":{const v=this.evaluate(node.value);if(node.op==="-")return -this.number(v);if(node.op==="+")return this.number(v);return !this.truthy(v);}
      case "Binary":if(node.op==="and")return this.truthy(this.evaluate(node.left))&&this.truthy(this.evaluate(node.right));if(node.op==="or")return this.truthy(this.evaluate(node.left))||this.truthy(this.evaluate(node.right));return this.binary(node.op,this.evaluate(node.left),this.evaluate(node.right));
      case "Array":return node.elements.map(e=>this.evaluate(e));
      case "Map":{const map=new Map();for(const entry of node.entries){const key=this.evaluate(entry.key);if(!["string","number","boolean"].includes(typeof key))throw new Error("Map keys must be strings, numbers, or booleans");map.set(key,this.evaluate(entry.value));}return map;}
      case "Super":{const receiver=this.env.get("self"),owner=this.env.get("__class");if(!owner?.parent)throw new Error("super used without a parent class");return{kind:"super",receiver,klass:owner.parent};}
      case "Index":{const obj=this.evaluate(node.object),i=this.evaluate(node.index);if(obj instanceof Map)return obj.get(i);if(!Array.isArray(obj)&&typeof obj!=="string")throw new Error("Indexing requires an array, string, or map");if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("Index out of range");return obj[i];}
      case "Member":return this.getMember(this.evaluate(node.object),node.property);
      case "Call":{const callee=this.evaluate(node.callee),args=node.args.map(a=>this.evaluate(a));return this.call(callee,args);}
      default:throw new Error("Unknown ASTRA expression: "+node.type);
    }
  }
  getMember(obj,key){
    if(obj?.kind==="module"){if(!Object.hasOwn(obj.exports,key))throw new Error(`Module has no export '${key}'`);return obj.exports[key];}
    if(obj?.kind==="super"){const found=this.findMethod(obj.klass,key);if(found)return{kind:"bound-method",fn:found.method,receiver:obj.receiver,ownerClass:found.owner};throw new Error("Parent class has no member "+key);}
    if(obj?.kind==="instance"){if(obj.fields.has(key))return obj.fields.get(key);const found=this.findMethod(obj.klass,key);if(found)return{kind:"bound-method",fn:found.method,receiver:obj,ownerClass:found.owner};throw new Error("Class "+obj.klass.name+" has no member "+key);}
    if(Array.isArray(obj)){
      if(key==="length")return obj.length;
      const methods={push:{min:1,max:1,fn:(a)=>{obj.push(a[0]);return obj.length;}},pop:{min:0,max:0,fn:()=>obj.pop() },includes:{min:1,max:1,fn:a=>obj.includes(a[0])},join:{min:0,max:1,fn:a=>obj.join(a[0]??",")},slice:{min:0,max:2,fn:a=>obj.slice(a[0]??0,a[1])}};
      if(methods[key])return{kind:"native-function",name:"array."+key,...methods[key]};}
    if(typeof obj==="string"){
      if(key==="length")return obj.length;
      const methods={upper:{min:0,max:0,fn:()=>obj.toUpperCase()},lower:{min:0,max:0,fn:()=>obj.toLowerCase()},trim:{min:0,max:0,fn:()=>obj.trim()},includes:{min:1,max:1,fn:a=>obj.includes(String(a[0]))},split:{min:0,max:1,fn:a=>obj.split(a[0]??"")},replace:{min:2,max:2,fn:a=>obj.replaceAll(String(a[0]),String(a[1]))}};
      if(methods[key])return{kind:"native-function",name:"string."+key,...methods[key]};}
    throw new Error("Cannot read property '"+key+"' from this value");
  }
  findMethod(klass,key){for(let current=klass;current;current=current.parent){if(current.methods.has(key))return{method:current.methods.get(key),owner:current};}return null;}
  assignTarget(target,op,value){
    if(target.type==="Variable"){const old=this.env.get(target.name),v=op==="="?value:this.binary(op[0],old,value);this.checkType(v,this.env.typeOf(target.name));this.env.assign(target.name,v);return;}
    if(target.type==="Index"){const obj=this.evaluate(target.object),i=this.evaluate(target.index);if(!Array.isArray(obj))throw new Error("Index assignment requires an array");if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("Array index out of range");obj[i]=op==="="?value:this.binary(op[0],obj[i],value);return;}
    if(target.type==="Member"){const obj=this.evaluate(target.object);if(obj?.kind!=="instance")throw new Error("Only instances have assignable fields");const old=obj.fields.get(target.property);obj.fields.set(target.property,op==="="?value:this.binary(op[0],old,value));return;}
    throw new Error("Invalid assignment target");
  }
  call(fn,args){
    if(fn?.kind==="native-function"){if(args.length<fn.min||args.length>fn.max)throw new Error(`${fn.name} expects ${fn.min===fn.max?fn.min:fn.min+"-"+fn.max} argument(s)`);return fn.fn(args);}
    if(fn?.kind==="bound-method")return this.callUser(fn.fn,args,fn.receiver,fn.ownerClass);
    if(fn?.kind==="user-function")return this.callUser(fn,args);
    if(fn?.kind==="class"){
      const instance={kind:"instance",klass:fn,fields:new Map()};
      const init=this.findMethod(fn,"init");
      if(init)this.callUser(init.method,args,instance,init.owner);else if(args.length)throw new Error(`Class '${fn.name}' takes no arguments`);
      return instance;
    }
    throw new Error("Value is not callable");
  }
  callUser(fn,args,receiver=null,ownerClass=null){
    const d=fn.declaration,params=d.params,expected=params.length-(receiver?1:0);
    if(args.length!==expected)throw new Error(`Function '${d.name}' expects ${expected} argument(s), got ${args.length}`);
    const local=new Environment(fn.closure);
    let offset=0;if(receiver){const first=params[0];if(!first||first.name!=="self")throw new Error("The first parameter of a class method must be 'self'");local.define("self",receiver);local.define("__class",ownerClass??receiver.klass);offset=1;}
    for(let i=offset;i<params.length;i++){const a=args[i-offset],p=params[i];this.checkType(a,p.annotation);local.define(p.name,a,p.annotation);}
    const old=this.env,oldLoopDepth=this.loopDepth,oldFunctionDepth=this.functionDepth;this.env=local;this.loopDepth=0;this.functionDepth++;let result=null;
    try{for(const s of d.body)this.execute(s);}catch(e){if(e instanceof ReturnSignal)result=e.value;else if(e instanceof BreakSignal||e instanceof ContinueSignal)throw new Error("Loop control cannot cross a function boundary");else throw e;}finally{this.env=old;this.loopDepth=oldLoopDepth;this.functionDepth=oldFunctionDepth;}
    this.checkType(result,d.returnType);return result;
  }
  importModule(node){
    if(this.env.has(node.name))throw new Error(`'${node.name}' is already declared`);
    const standard=this.standardModule(node.source);
    if(standard){this.env.define(node.name,standard);return;}
    const path=resolve(this.baseDir,node.source);let mod=this.moduleCache.get(path);
    if(!mod){
      const source=readFileSync(path,"utf8"),program=new Parser(new Lexer(source).scan()).parse();
      const child=new Interpreter(this.output,{baseDir:dirname(path),moduleCache:this.moduleCache});
      mod={kind:"module",exports:{},types:{}};this.moduleCache.set(path,mod);
      for(const s of program.body){child.execute(s);if(s.exported){if(["Declare","Function","Class"].includes(s.type))mod.exports[s.name]=child.env.get(s.name);if(["Class","TypeAlias"].includes(s.type))mod.types[s.name]=child.types.get(s.name);}}
    }
    for(const [typeName,typeValue] of Object.entries(mod.types??{})){if(this.types.has(typeName))throw new Error("Imported type "+typeName+" conflicts with an existing type");this.types.set(typeName,typeValue);}
    this.env.define(node.name,mod);
  }
  standardModule(source){
    const mod={kind:"module",exports:{}},native=(name,min,max,fn)=>({kind:"native-function",name,min,max,fn});
    const add=(name,min,max,fn)=>mod.exports[name]=native(source+"."+name,min,max,fn);
    if(source==="std/math"){
      for(const [name,fn] of Object.entries({abs:Math.abs,floor:Math.floor,ceil:Math.ceil,round:Math.round,sqrt:Math.sqrt,sin:Math.sin,cos:Math.cos,tan:Math.tan,log:Math.log,exp:Math.exp})){add(name,1,1,a=>fn(this.number(a[0])));}
      for(const [name,fn] of Object.entries({min:Math.min,max:Math.max,pow:Math.pow})){add(name,2,2,a=>fn(...a.map(v=>this.number(v))));}
      mod.exports.PI=Math.PI;mod.exports.E=Math.E;return mod;
    }
    if(source==="std/text"){
      add("length",1,1,a=>String(a[0]).length);add("upper",1,1,a=>String(a[0]).toUpperCase());add("lower",1,1,a=>String(a[0]).toLowerCase());add("trim",1,1,a=>String(a[0]).trim());add("contains",2,2,a=>String(a[0]).includes(String(a[1])));add("split",2,2,a=>String(a[0]).split(String(a[1])));add("join",2,2,a=>{if(!Array.isArray(a[0]))throw new Error("text.join expects an array");return a[0].join(String(a[1]));});return mod;
    }
    if(source==="std/array"){
      add("length",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.length expects an array");return a[0].length;});
      add("push",2,2,a=>{if(!Array.isArray(a[0]))throw new Error("array.push expects an array");a[0].push(a[1]);return a[0].length;});
      add("pop",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.pop expects an array");return a[0].pop();});
      add("sort",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.sort expects an array");return [...a[0]].sort((x,y)=>typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y)));});
      add("reverse",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("array.reverse expects an array");return [...a[0]].reverse();});return mod;
    }
    if(source==="std/random"){add("random",0,0,()=>Math.random());add("integer",2,2,a=>{const min=this.number(a[0]),max=this.number(a[1]);if(!Number.isInteger(min)||!Number.isInteger(max)||max<min)throw new Error("random.integer expects integer min <= max");return Math.floor(Math.random()*(max-min+1))+min;});return mod;}
    if(source==="std/map"){add("create",0,0,()=>new Map());add("from",1,1,a=>{if(!Array.isArray(a[0]))throw new Error("map.from expects an array of pairs");return new Map(a[0]);});return mod;}
    if(source==="std/sequence"){add("range",1,2,a=>{const start=a.length===1?0:this.number(a[0]),end=this.number(a[a.length-1]);if(a.length===1&&typeof a[0]!=="number")throw new Error("range expects numeric arguments");if(!Number.isInteger(start)||!Number.isInteger(end)||Math.abs(end-start)>50000)throw new Error("range bounds must be integers within 50000");const out=[];for(let i=start;i<end;i++)out.push(i);return out;});return mod;}
    return null;
  }
  checkType(value,annotation){
    if(!annotation)return;const expected=this.types.get(annotation);if(expected===undefined)throw new Error(`Unknown type '${annotation}'`);
    if(expected&&typeof expected==="object"&&expected.classType){if(value?.kind!=="instance"||value.klass.name!==expected.classType)throw new Error(`Type error: expected ${annotation}`);return;}
    const actual=value instanceof Map?"map":Array.isArray(value)?"array":value===null?"null":typeof value==="boolean"?"boolean":typeof value==="number"?"number":typeof value==="string"?"string":value?.kind==="user-function"||value?.kind==="bound-method"||value?.kind==="native-function"?"function":value?.kind==="instance"?"object":"object";
    if(expected!=="any"&&actual!==expected)throw new Error(`Type error: expected ${annotation}, got ${actual}`);
  }
  binary(op,a,b){
    if(op==="and")return this.truthy(a)&&this.truthy(b);if(op==="or")return this.truthy(a)||this.truthy(b);
    if(["==","!="].includes(op))return op==="=="?a===b:a!==b;
    if(["<","<=",">",">="].includes(op)){if(typeof a!==typeof b)throw new Error("Cannot compare different types");return {"<":a<b,"<=":a<=b,">":a>b,">=":a>=b}[op];}
    if(op==="+"&&(typeof a==="string"||typeof b==="string"))return String(a)+String(b);
    a=this.number(a);b=this.number(b);
    switch(op){case "+":return a+b;case "-":return a-b;case "*":return a*b;case "/":if(b===0)throw new Error("Division by zero");return a/b;case "%":if(b===0)throw new Error("Division by zero");return a%b;case "^":return a**b;default:throw new Error("Unknown operator "+op);}
  }
  number(v){if(typeof v!=="number"||!Number.isFinite(v))throw new Error("Expected a finite number");return v;}
  truthy(v){return Boolean(v);}
}
