export class BytecodeCompiler {
  constructor(){this.instructions=[];this.loops=[];this.iteratorCounter=0;this.scopeDepth=0;}
  emit(op,...args){this.instructions.push({op,args});return this.instructions.length-1;}
  patch(at,argIndex,value){this.instructions[at].args[argIndex]=value;}
  emitScopeUnwind(targetDepth){for(let d=this.scopeDepth;d>targetDepth;d--)this.emit("EXIT_SCOPE");}
  compile(program){this.instructions=[];this.loops=[];this.iteratorCounter=0;this.scopeDepth=0;for(const node of program.body)this.statement(node);this.emit("HALT");return this.instructions;}
  statement(node){
    switch(node.type){
      case "Declare":this.expression(node.value);this.emit("DECLARE",node.name);return;
      case "Speak":this.expression(node.value);this.emit("PRINT");return;
      case "AssignTarget":
        if(node.target.type==="Variable"){if(node.op!=="="){this.emit("LOAD",node.target.name);this.expression(node.value);this.emit("BINARY",node.op[0]);}else this.expression(node.value);this.emit("STORE",node.target.name);return;}
        if(node.target.type==="Index"&&node.op==="="){this.expression(node.target.object);this.expression(node.target.index);this.expression(node.value);this.emit("SET_INDEX");return;}
        throw this.unsupported("VM assignment target",node.type);
      case "ExpressionStatement":this.expression(node.expression);this.emit("POP");return;
      case "If":{
        this.expression(node.test);const falseJump=this.emit("JUMP_IF_FALSE",null);
        this.emit("ENTER_SCOPE");this.scopeDepth++;
        for(const child of node.consequent)this.statement(child);
        this.emit("EXIT_SCOPE");this.scopeDepth--;
        if(node.alternate.length){
          const endJump=this.emit("JUMP",null);this.patch(falseJump,0,this.instructions.length);
          this.emit("ENTER_SCOPE");this.scopeDepth++;
          for(const child of node.alternate)this.statement(child);
          this.emit("EXIT_SCOPE");this.scopeDepth--;
          this.patch(endJump,0,this.instructions.length);
        }else this.patch(falseJump,0,this.instructions.length);
        return;
      }
      case "While":{
        const loopScopeDepth=this.scopeDepth,start=this.instructions.length;
        this.expression(node.test);const endJump=this.emit("JUMP_IF_FALSE",null);
        const loop={breaks:[],continues:[],breakScopeDepth:loopScopeDepth,continueScopeDepth:loopScopeDepth,continueTarget:start,iteratorId:null};
        this.emit("ENTER_SCOPE");this.scopeDepth++;this.loops.push(loop);
        for(const child of node.body)this.statement(child);
        this.emit("EXIT_SCOPE");this.scopeDepth--;
        this.emit("JUMP",start);
        const end=this.instructions.length;this.patch(endJump,0,end);
        for(const b of loop.breaks)this.patch(b,0,end);
        for(const j of loop.continues)this.patch(j,0,start);
        this.loops.pop();return;
      }
      case "For":{
        const outerDepth=this.scopeDepth,iteratorId=this.iteratorCounter++;
        this.emit("ENTER_SCOPE");this.scopeDepth++;
        this.expression(node.iterable);
        const init=this.emit("ITER_INIT",node.name,iteratorId,null);
        const start=this.instructions.length;
        const loop={breaks:[],continues:[],breakScopeDepth:outerDepth,continueScopeDepth:outerDepth+1,continueTarget:null,iteratorId};
        this.emit("ENTER_SCOPE");this.scopeDepth++;this.loops.push(loop);
        for(const child of node.body)this.statement(child);
        this.emit("EXIT_SCOPE");this.scopeDepth--;
        const next=this.instructions.length;
        this.emit("ITER_NEXT",node.name,iteratorId,start,null);
        loop.continueTarget=next;
        const cleanup=this.instructions.length;
        this.emit("ITER_END",iteratorId);
        this.emit("EXIT_SCOPE");this.scopeDepth--;
        const end=this.instructions.length;
        this.patch(init,2,cleanup);
        const nextInstruction=next;
        this.patch(nextInstruction,3,cleanup);
        for(const j of loop.continues)this.patch(j,0,next);
        for(const b of loop.breaks)this.patch(b,0,end);
        this.loops.pop();return;
      }
      case "Break":{
        const loop=this.loops[this.loops.length-1];if(!loop)throw new Error("ASTRA VM compile error: break outside loop");
        this.emitScopeUnwind(loop.breakScopeDepth);
        if(loop.iteratorId!==null)this.emit("ITER_DROP",loop.iteratorId);
        loop.breaks.push(this.emit("JUMP",null));return;
      }
      case "Continue":{
        const loop=this.loops[this.loops.length-1];if(!loop)throw new Error("ASTRA VM compile error: continue outside loop");
        this.emitScopeUnwind(loop.continueScopeDepth);
        loop.continues.push(this.emit("JUMP",null));return;
      }
      default:throw this.unsupported("statement",node.type);
    }
  }
  expression(node){
    switch(node.type){
      case "Literal":this.emit("CONST",node.value);return;
      case "Variable":this.emit("LOAD",node.name);return;
      case "Unary":this.expression(node.value);this.emit("UNARY",node.op);return;
      case "Binary":{
        if(node.op==="and"){
          this.expression(node.left);this.emit("TO_BOOL");const jf=this.emit("JUMP_IF_FALSE",null);
          this.expression(node.right);this.emit("TO_BOOL");const jend=this.emit("JUMP",null);
          this.patch(jf,0,this.instructions.length);this.emit("CONST",false);this.patch(jend,0,this.instructions.length);return;
        }
        if(node.op==="or"){
          this.expression(node.left);this.emit("TO_BOOL");const jf=this.emit("JUMP_IF_FALSE",null);
          this.emit("CONST",true);const jend=this.emit("JUMP",null);
          this.patch(jf,0,this.instructions.length);this.expression(node.right);this.emit("TO_BOOL");this.patch(jend,0,this.instructions.length);return;
        }
        this.expression(node.left);this.expression(node.right);this.emit("BINARY",node.op);return;
      }
      case "Array":for(const item of node.elements)this.expression(item);this.emit("BUILD_ARRAY",node.elements.length);return;
      case "Map":for(const entry of node.entries){this.expression(entry.key);this.expression(entry.value);}this.emit("BUILD_MAP",node.entries.length);return;
      case "Index":this.expression(node.object);this.expression(node.index);this.emit("GET_INDEX");return;
      case "Member":this.expression(node.object);this.emit("GET_MEMBER",node.property);return;
      default:throw this.unsupported("expression",node.type);
    }
  }
  unsupported(kind,type){return new Error("ASTRA VM compile error: unsupported "+kind+" '"+type+"' in this VM version");}
}
const OPCODES=new Set(["CONST","LOAD","DECLARE","STORE","PRINT","POP","TO_BOOL","ENTER_SCOPE","EXIT_SCOPE","UNARY","BINARY","BUILD_ARRAY","BUILD_MAP","SET_INDEX","GET_INDEX","GET_MEMBER","JUMP","JUMP_IF_FALSE","ITER_INIT","ITER_NEXT","ITER_END","ITER_DROP","HALT"]);
const JUMP_ARGUMENTS={JUMP:[0],JUMP_IF_FALSE:[0],ITER_INIT:[2],ITER_NEXT:[2,3]};
const ARGUMENT_COUNTS={CONST:1,LOAD:1,DECLARE:1,STORE:1,PRINT:0,POP:0,TO_BOOL:0,ENTER_SCOPE:0,EXIT_SCOPE:0,UNARY:1,BINARY:1,BUILD_ARRAY:1,BUILD_MAP:1,SET_INDEX:0,GET_INDEX:0,GET_MEMBER:1,JUMP:1,JUMP_IF_FALSE:1,ITER_INIT:3,ITER_NEXT:4,ITER_END:1,ITER_DROP:1,HALT:0};
export function validateBytecode(code){
  if(!Array.isArray(code)||code.length===0)throw new Error("ASTRA bytecode: instructions must be a non-empty array");
  let haltCount=0;
  for(let index=0;index<code.length;index++){
    const instruction=code[index];
    if(!instruction||typeof instruction!=="object"||Array.isArray(instruction))throw new Error("ASTRA bytecode: invalid instruction at "+index);
    if(typeof instruction.op!=="string"||!OPCODES.has(instruction.op))throw new Error("ASTRA bytecode: unknown opcode at "+index);
    if(!Array.isArray(instruction.args))throw new Error("ASTRA bytecode: args must be an array at "+index);
    const args=instruction.args;
    if(args.length!==ARGUMENT_COUNTS[instruction.op])throw new Error("ASTRA bytecode: incorrect operand count at "+index);
    const jumpArguments=JUMP_ARGUMENTS[instruction.op];
    if(jumpArguments){
      for(const argumentIndex of jumpArguments){
        const target=args[argumentIndex];
        if(!Number.isInteger(target)||target<0||target>=code.length)throw new Error("ASTRA bytecode: invalid jump target at "+index);
      }
    }
    if(["LOAD","DECLARE","STORE","GET_MEMBER"].includes(instruction.op)&&typeof args[0]!=="string")throw new Error("ASTRA bytecode: expected a string operand at "+index);
    if(["UNARY","BINARY"].includes(instruction.op)&&typeof args[0]!=="string")throw new Error("ASTRA bytecode: invalid operator at "+index);
    if(["BUILD_ARRAY","BUILD_MAP"].includes(instruction.op)&&(!Number.isInteger(args[0])||args[0]<0||args[0]>100000))throw new Error("ASTRA bytecode: invalid collection size at "+index);
    if(["ITER_INIT","ITER_NEXT"].includes(instruction.op)&& (typeof args[0]!=="string"||!Number.isInteger(args[1])||args[1]<0))throw new Error("ASTRA bytecode: invalid iterator operands at "+index);
    if(instruction.op==="HALT")haltCount++;
  }
  if(code[code.length-1].op!=="HALT"||haltCount!==1)throw new Error("ASTRA bytecode: exactly one final HALT instruction is required");
  return{ok:true,instructions:code.length};
}
export class VirtualMachine {
  constructor(output=console.log,options={}){this.output=output;this.maxSteps=options.maxSteps??500000;}
  run(code){
    validateBytecode(code);
    const stack=[],scopes=[new Map()],iterators=new Map();let pc=0,steps=0;
    const pop=()=>{if(!stack.length)throw new Error("ASTRA VM: stack underflow");return stack.pop();};
    const get=name=>{for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(name))return scopes[i].get(name);throw new Error("ASTRA VM: unknown variable '"+name+"'");};
    const define=(name,value)=>{const scope=scopes[scopes.length-1];if(scope.has(name))throw new Error("ASTRA VM: variable '"+name+"' already declared in this scope");scope.set(name,value);};
    const assign=(name,value)=>{for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(name)){scopes[i].set(name,value);return;}throw new Error("ASTRA VM: unknown variable '"+name+"'");};
    while(pc<code.length){
      if(++steps>this.maxSteps)throw new Error("ASTRA VM: instruction limit exceeded");
      const instruction=code[pc++],a=instruction.args;
      switch(instruction.op){
        case "CONST":stack.push(a[0]);break;
        case "LOAD":stack.push(get(a[0]));break;
        case "DECLARE":define(a[0],pop());break;
        case "STORE":assign(a[0],pop());break;
        case "PRINT":this.output(pop());break;
        case "POP":pop();break;
        case "TO_BOOL":stack.push(Boolean(pop()));break;
        case "ENTER_SCOPE":scopes.push(new Map());break;
        case "EXIT_SCOPE":if(scopes.length<=1)throw new Error("ASTRA VM: scope underflow");scopes.pop();break;
        case "UNARY":{const v=pop();if(a[0]==="not")stack.push(!v);else if(typeof v==="number")stack.push(a[0]==="-"?-v:v);else throw new Error("ASTRA VM: unary operator requires a number");break;}
        case "BINARY":{const b=pop(),v=pop();stack.push(this.binary(a[0],v,b));break;}
        case "BUILD_ARRAY":{const items=stack.splice(stack.length-a[0],a[0]);stack.push(items);break;}
        case "BUILD_MAP":{const values=stack.splice(stack.length-a[0]*2,a[0]*2),m=new Map();for(let i=0;i<values.length;i+=2)m.set(values[i],values[i+1]);stack.push(m);break;}
        case "SET_INDEX":{const value=pop(),i=pop(),obj=pop();if(obj instanceof Map)obj.set(i,value);else if(Array.isArray(obj)&&Number.isInteger(i)&&i>=0&&i<obj.length)obj[i]=value;else throw new Error("ASTRA VM: invalid index assignment");break;}
        case "GET_INDEX":{const i=pop(),obj=pop();if(obj instanceof Map){if(!obj.has(i))throw new Error("ASTRA VM: missing map key");stack.push(obj.get(i));}else{if(!Array.isArray(obj)&&typeof obj!=="string")throw new Error("ASTRA VM: value is not indexable");if(!Number.isInteger(i)||i<0||i>=obj.length)throw new Error("ASTRA VM: index out of range");stack.push(obj[i]);}break;}
        case "GET_MEMBER":{const obj=pop();if((Array.isArray(obj)||typeof obj==="string")&&a[0]==="length")stack.push(obj.length);else if(obj instanceof Map&&["size","length"].includes(a[0]))stack.push(obj.size);else throw new Error("ASTRA VM: unsupported property '"+a[0]+"'");break;}
        case "JUMP":pc=a[0];break;
        case "JUMP_IF_FALSE":if(!pop())pc=a[0];break;
        case "ITER_INIT":{const iterable=pop();if(!Array.isArray(iterable)&&typeof iterable!=="string"&&!(iterable instanceof Map))throw new Error("ASTRA VM: for requires array, string, or map");const values=iterable instanceof Map?Array.from(iterable.keys()):Array.from(iterable);iterators.set(a[1],{values,index:0});if(!values.length){pc=a[2];break;}define(a[0],values[0]);break;}
        case "ITER_NEXT":{const state=iterators.get(a[1]);if(!state)throw new Error("ASTRA VM: invalid iterator state");state.index++;if(state.index>=state.values.length){pc=a[3];}else{assign(a[0],state.values[state.index]);pc=a[2];}break;}
        case "ITER_END":iterators.delete(a[0]);break;
        case "ITER_DROP":iterators.delete(a[0]);break;
        case "HALT":return{stack,environment:scopes[0],steps};
        default:throw new Error("ASTRA VM: unknown opcode "+instruction.op);
      }
    }
    return{stack,environment:scopes[0],steps};
  }
  binary(op,a,b){
    if(op==="and")return Boolean(a)&&Boolean(b);if(op==="or")return Boolean(a)||Boolean(b);
    if(op==="==")return a===b;if(op==="!=")return a!==b;
    if(["<","<=",">",">="].includes(op)){if(typeof a!==typeof b)throw new Error("ASTRA VM: cannot compare different types");return{"<":a<b,"<=":a<=b,">":a>b,">=":a>=b}[op];}
    if(op==="+"&&(typeof a==="string"||typeof b==="string"))return String(a)+String(b);
    if(typeof a!=="number"||typeof b!=="number"||!Number.isFinite(a)||!Number.isFinite(b))throw new Error("ASTRA VM: arithmetic requires finite numbers");
    switch(op){case "+":return a+b;case "-":return a-b;case "*":return a*b;case "/":if(b===0)throw new Error("Division by zero");return a/b;case "%":if(b===0)throw new Error("Division by zero");return a%b;case "^":return a**b;default:throw new Error("ASTRA VM: unknown operator "+op);}
  }
}
