export class Interpreter {
  constructor(output=console.log) { this.output=output; this.env=new Map(); this.steps=0; }
  run(program) { for (const statement of program.body) this.execute(statement); }
  execute(node) {
    if (++this.steps > 100000) throw new Error("ASTRA: execution step limit exceeded");
    switch(node.type) {
      case "Declare": if(this.env.has(node.name)) throw new Error(`Variable '${node.name}' is already declared`); this.env.set(node.name,this.evaluate(node.value)); break;
      case "Speak": this.output(this.evaluate(node.value)); break;
      case "Assign": {
        if(!this.env.has(node.name)) throw new Error(`Unknown variable '${node.name}'`);
        const value=this.evaluate(node.value), old=this.env.get(node.name);
        this.env.set(node.name,node.op==="="?value:this.binary(node.op[0],old,value)); break;
      }
      case "If": for(const s of (this.truthy(this.evaluate(node.test))?node.consequent:node.alternate)) this.execute(s); break;
      case "While": { let guard=0; while(this.truthy(this.evaluate(node.test))) { if(++guard>10000) throw new Error("ASTRA: loop limit exceeded"); for(const s of node.body) this.execute(s); } break; }
      default: throw new Error("Unknown ASTRA statement: "+node.type);
    }
  }
  evaluate(node) {
    switch(node.type) {
      case "Literal": return node.value;
      case "Variable": if(!this.env.has(node.name)) throw new Error(`Unknown variable '${node.name}'`); return this.env.get(node.name);
      case "Unary": { const v=this.evaluate(node.value); if(node.op==="-") return -this.number(v); if(node.op==="+") return this.number(v); return !this.truthy(v); }
      case "Binary": return this.binary(node.op,this.evaluate(node.left),this.evaluate(node.right));
      default: throw new Error("Unknown ASTRA expression: "+node.type);
    }
  }
  binary(op,a,b) {
    if(op==="and") return this.truthy(a)&&this.truthy(b);
    if(op==="or") return this.truthy(a)||this.truthy(b);
    if(["==","!="].includes(op)) return op==="=="?a===b:a!==b;
    if(["<","<=",">",">="].includes(op)) { if(typeof a!==typeof b) throw new Error("Cannot compare different types"); return {"<":a<b,"<=":a<=b,">":a>b,">=":a>=b}[op]; }
    if(op==="+" && (typeof a==="string"||typeof b==="string")) return String(a)+String(b);
    a=this.number(a); b=this.number(b);
    switch(op) { case "+":return a+b; case "-":return a-b; case "*":return a*b; case "/":if(b===0)throw new Error("Division by zero");return a/b; case "%":if(b===0)throw new Error("Division by zero");return a%b; case "^":return a**b; default:throw new Error("Unknown operator "+op); }
  }
  number(v) { if(typeof v!=="number"||!Number.isFinite(v)) throw new Error("Expected a finite number"); return v; }
  truthy(v) { return Boolean(v); }
}
