const PRECEDENCE={or:1,and:2,"==":3,"!=":3,"<":4,"<=":4,">":4,">=":4,"+":5,"-":5,"*":6,"/":6,"%":6,"^":7};
export class Parser {
  constructor(tokens){this.tokens=tokens;this.current=0;}
  parse(){const body=[];this.skipLines();while(!this.check("EOF")){body.push(this.statement());this.skipLines();}return{type:"Program",body};}
  statement(){
    if(this.matchKeyword("export")){const declaration=this.statement();if(!["Declare","Function","TypeAlias"].includes(declaration.type))throw this.error("Only values, functions, and types can be exported");declaration.exported=true;return declaration;}
    if(this.matchKeyword("value")){const name=this.consume("IDENT","Expected variable name").value;let annotation=null;if(this.matchOp(":"))annotation=this.consumeTypeName();this.consumeOp(":=");return{type:"Declare",name,annotation,value:this.expression()};}
    if(this.matchKeyword("type")){const name=this.consume("IDENT","Expected type name").value;this.consumeOp("=");const target=this.consume("IDENT","Expected built-in type").value;return{type:"TypeAlias",name,target};}
    if(this.matchKeyword("speak"))return{type:"Speak",value:this.expression()};
    if(this.matchKeyword("import")){const source=this.consume("STRING","Expected module path string").value;this.consumeKeyword("as");const name=this.consume("IDENT","Expected module alias").value;return{type:"Import",source,name};}
    if(this.matchKeyword("fn")){const name=this.consume("IDENT","Expected function name").value;this.consumeOp("(");const params=[];if(!this.checkOp(")")){do{const p=this.consume("IDENT","Expected parameter name").value;let annotation=null;if(this.matchOp(":"))annotation=this.consumeTypeName();params.push({name:p,annotation});}while(this.matchOp(","));}this.consumeOp(")");this.skipLines();const body=this.block(["end"]);this.consumeKeyword("end");return{type:"Function",name,params,body};}
    if(this.matchKeyword("return"))return{type:"Return",value:this.check("NEWLINE")||this.check("EOF")?{type:"Literal",value:null}:this.expression()};
    if(this.matchKeyword("if")){const test=this.expression();this.consumeKeyword("then");this.skipLines();const consequent=this.block(["else","end"]);let alternate=[];if(this.matchKeyword("else")){this.skipLines();alternate=this.block(["end"]);}this.consumeKeyword("end");return{type:"If",test,consequent,alternate};}
    if(this.matchKeyword("while")){const test=this.expression();this.consumeKeyword("do");this.skipLines();const body=this.block(["end"]);this.consumeKeyword("end");return{type:"While",test,body};}
    if(this.check("IDENT")){
      const save=this.current;const target=this.expression();
      if(this.matchOp("=")||this.matchOp("+=")||this.matchOp("-=")||this.matchOp("*=")||this.matchOp("/=")){const op=this.previous().value;const value=this.expression();if(target.type==="Variable")return{type:"Assign",name:target.name,op,value};if(target.type==="Index")return{type:"IndexAssign",target,op,value};throw this.error("Invalid assignment target");}
      this.current=save;
    }
    throw this.error("Expected a statement");
  }
  block(stops){const body=[];while(!this.check("EOF")&&!(this.check("KEYWORD")&&stops.includes(this.peek().value))){body.push(this.statement());this.skipLines();}return body;}
  expression(min=0){let left=this.prefix();while(this.check("OP")||(this.check("KEYWORD")&&["and","or"].includes(this.peek().value))){const op=this.peek().value,prec=PRECEDENCE[op];if(prec===undefined||prec<min)break;this.advance();const right=this.expression(prec+(op==="^"?0:1));left={type:"Binary",op,left,right};}return left;}
  prefix(){
    if(this.matchOp("-")||this.matchOp("+")||this.matchKeyword("not")){const op=this.previous().value;return{type:"Unary",op,value:this.expression(8)};}
    let node;
    if(this.matchOp("(")){node=this.expression();this.consumeOp(")");}
    else if(this.match("NUMBER")||this.match("STRING"))node={type:"Literal",value:this.previous().value};
    else if(this.matchKeyword("true"))node={type:"Literal",value:true};
    else if(this.matchKeyword("false"))node={type:"Literal",value:false};
    else if(this.matchKeyword("array")){this.consumeOp("[");const elements=[];if(!this.checkOp("]")){do{elements.push(this.expression());}while(this.matchOp(","));}this.consumeOp("]");node={type:"Array",elements};}
    else if(this.matchOp("[")){const elements=[];if(!this.checkOp("]")){do{elements.push(this.expression());}while(this.matchOp(","));}this.consumeOp("]");node={type:"Array",elements};}
    else if(this.match("IDENT"))node={type:"Variable",name:this.previous().value};
    else throw this.error("Expected an expression");
    while(true){
      if(this.matchOp("(")){const args=[];if(!this.checkOp(")")){do{args.push(this.expression());}while(this.matchOp(","));}this.consumeOp(")");node={type:"Call",callee:node,args};}
      else if(this.matchOp("[")){const index=this.expression();this.consumeOp("]");node={type:"Index",object:node,index};}
      else if(this.matchOp(".")){const property=this.consume("IDENT","Expected property name").value;node={type:"Member",object:node,property};}
      else break;
    }
    return node;
  }
  skipLines(){while(this.match("NEWLINE")){}}
  match(t){if(this.check(t)){this.advance();return true;}return false;}
  matchKeyword(v){if(this.check("KEYWORD")&&this.peek().value===v){this.advance();return true;}return false;}
  matchOp(v){if(this.checkOp(v)){this.advance();return true;}return false;}
  checkOp(v){return this.check("OP")&&this.peek().value===v;}
  consume(t,m){if(this.check(t))return this.advance();throw this.error(m);}\n  consumeTypeName(){if(this.check("IDENT")||this.check("KEYWORD"))return this.advance().value;throw this.error("Expected type name");}
  consumeOp(v){if(!this.matchOp(v))throw this.error("Expected "+v);}
  consumeKeyword(v){if(!this.matchKeyword(v))throw this.error("Expected "+v);}
  check(t){return this.peek().type===t;}
  advance(){if(!this.check("EOF"))this.current++;return this.previous();}
  peek(n=0){return this.tokens[this.current+n]??this.tokens[this.tokens.length-1];}
  previous(){return this.tokens[this.current-1];}
  error(m){const t=this.peek();return new SyntaxError(`ASTRA ${t.line}:${t.column}: ${m}`);}
}
