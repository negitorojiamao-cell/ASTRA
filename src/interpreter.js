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
class ReturnSignal { constructor(value){this.value=value;} }

export class Interpreter {
  constructor(output=console.log,options={}) {
    this.output=output;this.env=options.env??new Environment();this.steps=0;
    this.baseDir=options.baseDir??process.cwd();this.moduleCache=options.moduleCache??new Map();
    this.types=new Map([["number","number"],["string","string"],["boolean","boolean"],["array","array"],["function","function"],["any","any"]]);
  }
  run(program){for(const statement of program.body)this.execute(statement);return this.env;}
  execute(node){
    if(++this.steps>100000)throw new Error("ASTRA: execution step limit exceeded");
    switch(node.type){
      case "Declare":{const value=this.evaluate(node.value);this.checkType(value,node.annotation);this.env.define(node.name,value,node.annotation);if(node.exported)this.env.defineExport?.(node.name);break;}
      case "Speak":this.output(this.evaluate(node.value));break;
      case "Assign":{const value=node.op==="="?this.evaluate(node.value):this.binary(node.op[0],this.env.get(node.name),this.evaluate(node.value));this.checkType(value,this.env.typeOf(node.name));this.env.assign(node.name,value);break;}
      case "IndexAssign":{const target=this.evaluate(node.target.object),index=this.evaluate(node.target.index),value=this.evaluate(node.value);if(!Array.isArray(target))throw new Error("Index assignment requires an array");if(!Number.isInteger(index)||index<0||index>=target.length)throw new Error("Array index out of range");target[index]=node.op==="="?value:this.binary(node.op[0],target[index],value);break;}
      case "If":for(const s of (this.truthy(this.evaluate(node.test))?node.consequent:node.alternate))this.execute(s);break;
      case "While":{let guard=0;while(this.truthy(this.evaluate(node.test))){if(++guard>10000)throw new Error("ASTRA: loop limit exceeded");for(const s of node.body)this.execute(s);}break;}
      case "Function":{const fn={kind:"user-function",declaration:node,closure:this.env};this.env.define(node.name,fn,"function");break;}
      case "Return":throw new ReturnSignal(this.evaluate(node.value));
      case "TypeAlias":if(!this.types.has(node.target))throw new Error(`Unknown base type '${node.target}'`);this.types.set(node.name,node.target);break;
      case "Import":this.importModule(node);break;
      default:throw new Error("Unknown ASTRA statement: "+node.type);
    }
  }
  evaluate(node){
    switch(node.type){
      case "Literal":return node.value;
      case "Variable":return this.env.get(node.name);
      case "Unary":{const v=this.evaluate(node.value);if(node.op==="-")return -this.number(v);if(node.op==="+")return this.number(v);return !this.truthy(v);}
      case "Binary":if(node.op==="and")return this.truthy(this.evaluate(node.left))&&this.truthy(this.evaluate(node.right));if(node.op==="or")return this.truthy(this.evaluate(node.left))||this.truthy(this.evaluate(node.right));return this.binary(node.op,this.evaluate(node.left),this.evaluate(node.right));
      case "Array":return node.elements.map(e=>this.evaluate(e));
      case "Index":{const obj=this.evaluate(node.object),i=this.evaluate(node.index);if(!Array.isArray(obj)&&typeof obj!=="string")throw new Error("Indexing requires an array or string");if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("Index out of range");return obj[i];}
      case "Member":{const obj=this.evaluate(node.object);if(obj?.kind==="module"){if(!Object.hasOwn(obj.exports,node.property))throw new Error(`Module has no export '${node.property}'`);return obj.exports[node.property];}if(Array.isArray(obj)&&node.property==="length")return obj.length;if(typeof obj==="string"&&node.property==="length")return obj.length;throw new Error(`Unknown property '${node.property}'`);}
      case "Call":{const callee=this.evaluate(node.callee),args=node.args.map(a=>this.evaluate(a));return this.call(callee,args);}
      default:throw new Error("Unknown ASTRA expression: "+node.type);
    }
  }
  call(fn,args){
    if(!fn||fn.kind!=="user-function")throw new Error("Value is not callable");
    const d=fn.declaration;if(args.length!==d.params.length)throw new Error(`Function '${d.name}' expects ${d.params.length} argument(s), got ${args.length}`);
    const local=new Environment(fn.closure);
    d.params.forEach((p,i)=>{this.checkType(args[i],p.annotation);local.define(p.name,args[i],p.annotation);});
    const previous=this.env;this.env=local;
    try{for(const s of d.body)this.execute(s);return null;}catch(e){if(e instanceof ReturnSignal)return e.value;throw e;}finally{this.env=previous;}
  }
  importModule(node){
    const path=resolve(this.baseDir,node.source);
    if(this.env.has(node.name))throw new Error(`'${node.name}' is already declared`);
    let moduleValue=this.moduleCache.get(path);
    if(!moduleValue){
      const source=readFileSync(path,"utf8"),program=new Parser(new Lexer(source).scan()).parse();
      const child=new Interpreter(this.output,{baseDir:dirname(path),moduleCache:this.moduleCache});
      moduleValue={kind:"module",exports:{}};
      this.moduleCache.set(path,moduleValue);
      for(const statement of program.body){child.execute(statement);if(statement.exported){if(statement.type==="Declare"||statement.type==="Function")moduleValue.exports[statement.name]=child.env.get(statement.name);}}
    }
    this.env.define(node.name,moduleValue);
  }
  checkType(value,annotation){
    if(!annotation)return;
    const type=this.types.get(annotation);if(!type)throw new Error(`Unknown type '${annotation}'`);
    const actual=Array.isArray(value)?"array":value===null?"null":typeof value==="boolean"?"boolean":typeof value==="number"?"number":typeof value==="string"?"string":value?.kind==="user-function"?"function":"object";
    if(type!=="any"&&actual!==type)throw new Error(`Type error: expected ${annotation}, got ${actual}`);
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
