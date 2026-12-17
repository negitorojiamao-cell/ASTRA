const PRECEDENCE={or:1,and:2,"==":3,"!=":3,"<":4,"<=":4,">":4,">=":4,"+":5,"-":5,"*":6,"/":6,"%":6,"^":7};
export class Parser {
  constructor(tokens){this.tokens=tokens;this.current=0;}
  parse(){const body=[];this.skipLines();while(!this.check("EOF")){body.push(this.statement());this.skipLines();}return{type:"Program",body};}
  statement(){
    const token=this.peek(),node=this.parseStatement();
    if(node&&typeof node==="object"){node.line??=token.line;node.column??=token.column;}
    return node;
  }
  parseStatement(){
    if(this.matchKeyword("export")){const d=this.statement();if(!["Declare","Function","TypeAlias","Class"].includes(d.type))throw this.error("This declaration cannot be exported");d.exported=true;return d;}
    const constant=this.matchKeyword("const");if(constant||this.matchKeyword("value")){const name=this.consume("IDENT","Expected variable name").value;let annotation=null;if(this.matchOp(":"))annotation=this.parseType();this.consumeOp(":=");return{type:"Declare",name,annotation,value:this.expression(),constant};}
    if(this.matchKeyword("type")){const name=this.consume("IDENT","Expected type name").value;this.consumeOp("=");const target=this.parseType();return{type:"TypeAlias",name,target};}
    if(this.matchKeyword("class")){
      const name=this.consume("IDENT","Expected class name").value;let parent=null;if(this.matchKeyword("extends"))parent=this.consume("IDENT","Expected parent class name").value;this.skipLines();const methods=[];
      while(!this.check("EOF")&&!this.checkKeyword("end")){
        const asyncMethod=this.checkKeyword("async")&&this.peek(1).type==="KEYWORD"&&this.peek(1).value==="fn";
        if(!this.checkKeyword("fn")&&!asyncMethod)throw this.error("Class bodies can contain function methods");
        methods.push(this.statement());this.skipLines();
      }
      this.consumeKeyword("end");return{type:"Class",name,parent,methods};
    }
    if(this.matchKeyword("speak"))return{type:"Speak",value:this.expression()};
    if(this.matchKeyword("import")){const source=this.consume("STRING","Expected module path string").value;this.consumeKeyword("as");const name=this.consumeTypeName();return{type:"Import",source,name};}
    if(this.checkKeyword("async")&&this.peek(1).type==="KEYWORD"&&this.peek(1).value==="fn"){this.advance();this.advance();return this.functionDeclaration(true);}
    if(this.matchKeyword("fn"))return this.functionDeclaration(false);
    if(this.matchKeyword("return"))return{type:"Return",value:this.isTerminator()?{type:"Literal",value:null}:this.expression()};
    if(this.matchKeyword("throw"))return{type:"Throw",value:this.expression()};
    if(this.matchKeyword("break"))return{type:"Break"};
    if(this.matchKeyword("continue"))return{type:"Continue"};
    if(this.matchKeyword("if")){const test=this.expression();this.consumeKeyword("then");this.skipLines();const consequent=this.block(["else","end"]);let alternate=[];if(this.matchKeyword("else")){this.skipLines();alternate=this.block(["end"]);}this.consumeKeyword("end");return{type:"If",test,consequent,alternate};}
    if(this.matchKeyword("while")){const test=this.expression();this.consumeKeyword("do");this.skipLines();const body=this.block(["end"]);this.consumeKeyword("end");return{type:"While",test,body};}
    if(this.matchKeyword("for")){const name=this.consume("IDENT","Expected loop variable").value;this.consumeKeyword("in");const iterable=this.expression();this.consumeKeyword("do");this.skipLines();const body=this.block(["end"]);this.consumeKeyword("end");return{type:"For",name,iterable,body};}
    if(this.matchKeyword("try")){this.skipLines();const body=this.block(["catch","finally","end"]);let handler=null,finalizer=[];if(this.matchKeyword("catch")){const name=this.consumeTypeName();this.skipLines();handler={name,body:this.block(["finally","end"])};}if(this.matchKeyword("finally")){this.skipLines();finalizer=this.block(["end"]);}if(!handler&&!finalizer)throw this.error("try requires catch or finally");this.consumeKeyword("end");return{type:"Try",body,handler,finalizer};}
    if(this.check("IDENT")||this.checkKeyword("async")||this.checkKeyword("await")){const target=this.expression();if(this.matchOp("=")||this.matchOp("+=")||this.matchOp("-=")||this.matchOp("*=")||this.matchOp("/=")){const op=this.previous().value,value=this.expression();if(["Variable","Index","Member"].includes(target.type))return{type:"AssignTarget",target,op,value};throw this.error("Invalid assignment target");}if(target.type==="Call"||target.type==="Await")return{type:"ExpressionStatement",expression:target};}
    throw this.error("Expected a statement");
  }
  functionDeclaration(isAsync){
    const name=this.consumeTypeName(),typeParams=[];if(this.matchOp("<")){do{typeParams.push(this.consume("IDENT","Expected generic type parameter").value);}while(this.matchOp(","));this.consumeOp(">");}
    this.consumeOp("(");const params=[];let optionalSeen=false;if(!this.checkOp(")")){do{const p=this.consume("IDENT","Expected parameter name").value;let annotation=null;if(this.matchOp(":"))annotation=this.parseType();const hasDefault=this.matchOp("=");let defaultValue=null;if(hasDefault){optionalSeen=true;defaultValue=this.expression();}else if(optionalSeen)throw this.error("Required parameters cannot follow default parameters");params.push({name:p,annotation,hasDefault,defaultValue});}while(this.matchOp(","));}
    this.consumeOp(")");let returnType=null;if(this.matchOp(":"))returnType=this.parseType();this.skipLines();const body=this.block(["end"]);this.consumeKeyword("end");return{type:"Function",name,params,returnType,typeParams,async:Boolean(isAsync),body};
  }
  parseType(){const members=[this.parsePrimaryType()];while(this.matchOp("|"))members.push(this.parsePrimaryType());return [...new Set(members)].join(" | ");}
  parsePrimaryType(){let name=this.consumeTypeName();if(this.matchOp("<")){const args=[];do{args.push(this.parseType());}while(this.matchOp(","));this.consumeOp(">");name+="<"+args.join(",")+">";}return name;}
  isTerminator(){return this.check("NEWLINE")||this.check("EOF")||["end","catch","finally","else"].some(v=>this.checkKeyword(v));}
  block(stops){const body=[];while(!this.check("EOF")&&!(this.check("KEYWORD")&&stops.includes(this.peek().value))){body.push(this.statement());this.skipLines();}return body;}
  expression(min=0){
    const token=this.peek(),node=this.parseExpression(min);
    if(node&&typeof node==="object"){node.line??=token.line;node.column??=token.column;}
    return node;
  }
  parseExpression(min=0){let left=this.prefix();while(this.check("OP")||(this.check("KEYWORD")&&["and","or"].includes(this.peek().value))){const op=this.peek().value,prec=PRECEDENCE[op];if(prec===undefined||prec<min)break;this.advance();const right=this.expression(prec+(op==="^"?0:1));left={type:"Binary",op,left,right};}return left;}
  prefix(){
    if(this.matchOp("-")||this.matchOp("+")||this.matchKeyword("not")){const op=this.previous().value;return{type:"Unary",op,value:this.expression(8)};}
    let node;
    if(this.matchKeyword("await"))node={type:"Await",value:this.expression(8)};
    else if(this.matchKeyword("super"))node={type:"Super"};
    else if(this.matchKeyword("async"))node={type:"Variable",name:"async"};
    else if(this.matchOp("(")){node=this.expression();this.consumeOp(")");}
    else if(this.match("NUMBER")||this.match("STRING"))node={type:"Literal",value:this.previous().value};
    else if(this.matchKeyword("true"))node={type:"Literal",value:true};
    else if(this.matchKeyword("false"))node={type:"Literal",value:false};
    else if(this.matchKeyword("null"))node={type:"Literal",value:null};
    else if(this.matchOp("[")){const elements=[];if(!this.checkOp("]")){do{elements.push(this.expression());}while(this.matchOp(","));}this.consumeOp("]");node={type:"Array",elements};}
    else if(this.matchOp("{")){const entries=[];if(!this.checkOp("}")){do{const key=this.expression();this.consumeOp(":");const value=this.expression();entries.push({key,value});}while(this.matchOp(","));}this.consumeOp("}");node={type:"Map",entries};}
    else if(this.match("IDENT")||this.matchKeyword("async"))node={type:"Variable",name:this.previous().value};
    else throw this.error("Expected an expression");
    while(true){
      if(this.matchOp("(")){const args=[];if(!this.checkOp(")")){do{args.push(this.expression());}while(this.matchOp(","));}this.consumeOp(")");node={type:"Call",callee:node,args};}
      else if(this.matchOp("[")){const index=this.expression();this.consumeOp("]");node={type:"Index",object:node,index};}
      else if(this.matchOp(".")){const property=this.consumeTypeName();node={type:"Member",object:node,property};}
      else break;
    }
    return node;
  }
  skipLines(){while(this.match("NEWLINE")){}}
  match(t){if(this.check(t)){this.advance();return true;}return false;}
  matchKeyword(v){if(this.checkKeyword(v)){this.advance();return true;}return false;}
  checkKeyword(v){return this.check("KEYWORD")&&this.peek().value===v;}
  matchOp(v){if(this.checkOp(v)){this.advance();return true;}return false;}
  checkOp(v){return this.check("OP")&&this.peek().value===v;}
  consume(t,m){if(this.check(t))return this.advance();throw this.error(m);}
  consumeTypeName(){if(this.check("IDENT")||this.check("KEYWORD"))return this.advance().value;throw this.error("Expected type or identifier name");}
  consumeOp(v){if(!this.matchOp(v))throw this.error("Expected "+v);}
  consumeKeyword(v){if(!this.matchKeyword(v))throw this.error("Expected "+v);}
  check(t){return this.peek().type===t;}
  advance(){if(!this.check("EOF"))this.current++;return this.previous();}
  peek(n=0){return this.tokens[this.current+n]??this.tokens[this.tokens.length-1];}
  previous(){return this.tokens[this.current-1];}
  error(m){const t=this.peek();return new SyntaxError("ASTRA "+t.line+":"+t.column+": "+m);}
}
