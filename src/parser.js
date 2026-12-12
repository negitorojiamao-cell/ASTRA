const PRECEDENCE = {or:1,and:2,"==":3,"!=":3,"<":4,"<=":4,">":4,">=":4,"+":5,"-":5,"*":6,"/":6,"%":6,"^":7};
export class Parser {
  constructor(tokens) { this.tokens=tokens; this.current=0; }
  parse() { const body=[]; this.skipLines(); while (!this.check("EOF")) { body.push(this.statement()); this.skipLines(); } return {type:"Program",body}; }
  statement() {
    if (this.matchKeyword("value")) { const name=this.consume("IDENT","Expected variable name").value; this.consumeOp(":="); const value=this.expression(); return {type:"Declare",name,value}; }
    if (this.matchKeyword("speak")) return {type:"Speak",value:this.expression()};
    if (this.matchKeyword("if")) {
      const test=this.expression(); this.consumeKeyword("then"); this.skipLines(); const consequent=this.block(["else","end"]); let alternate=[];
      if (this.matchKeyword("else")) { this.skipLines(); alternate=this.block(["end"]); }
      this.consumeKeyword("end"); return {type:"If",test,consequent,alternate};
    }
    if (this.matchKeyword("while")) {
      const test=this.expression(); this.consumeKeyword("do"); this.skipLines(); const body=this.block(["end"]); this.consumeKeyword("end"); return {type:"While",test,body};
    }
    if (this.check("IDENT") && this.peek(1).type==="OP" && ["=","+=","-=","*=","/="].includes(this.peek(1).value)) {
      const name=this.advance().value, op=this.advance().value, value=this.expression(); return {type:"Assign",name,op,value};
    }
    throw this.error("Expected a statement");
  }
  block(stops) { const body=[]; while (!this.check("EOF") && !(this.check("KEYWORD") && stops.includes(this.peek().value))) { body.push(this.statement()); this.skipLines(); } return body; }
  expression(min=0) {
    let left=this.prefix();
    while (this.check("OP") || (this.check("KEYWORD") && ["and","or"].includes(this.peek().value))) {
      const op=this.peek().value, prec=PRECEDENCE[op]; if (prec===undefined || prec<min) break;
      this.advance(); const right=this.expression(prec+(op==="^"?0:1)); left={type:"Binary",op,left,right};
    }
    return left;
  }
  prefix() {
    if (this.matchOp("-") || this.matchOp("+") || this.matchKeyword("not")) { const op=this.previous().value; return {type:"Unary",op, value:this.expression(8)}; }
    if (this.matchOp("(")) { const e=this.expression(); this.consumeOp(")"); return e; }
    if (this.match("NUMBER") || this.match("STRING")) return {type:"Literal",value:this.previous().value};
    if (this.matchKeyword("true")) return {type:"Literal",value:true};
    if (this.matchKeyword("false")) return {type:"Literal",value:false};
    if (this.match("IDENT")) return {type:"Variable",name:this.previous().value};
    throw this.error("Expected an expression");
  }
  skipLines() { while (this.match("NEWLINE")) {} }
  match(type) { if (this.check(type)) { this.advance(); return true; } return false; }
  matchKeyword(value) { if (this.check("KEYWORD") && this.peek().value===value) { this.advance(); return true; } return false; }
  matchOp(value) { if (this.check("OP") && this.peek().value===value) { this.advance(); return true; } return false; }
  consume(type,message) { if (this.check(type)) return this.advance(); throw this.error(message); }
  consumeOp(value) { if (!this.matchOp(value)) throw this.error("Expected "+value); }
  consumeKeyword(value) { if (!this.matchKeyword(value)) throw this.error("Expected "+value); }
  check(type) { return this.peek().type===type; }
  advance() { if (!this.check("EOF")) this.current++; return this.previous(); }
  peek(offset=0) { return this.tokens[this.current+offset] ?? this.tokens[this.tokens.length-1]; }
  previous() { return this.tokens[this.current-1]; }
  error(message) { const t=this.peek(); return new SyntaxError(`ASTRA ${t.line}:${t.column}: ${message}`); }
}
