export class Lexer {
  constructor(source){this.source=source.charCodeAt(0)===0xFEFF?source.slice(1):source;this.index=0;this.line=1;this.column=1;this.tokens=[];}
  scan(){
    while(!this.done()){
      const c=this.peek();
      if(c===" "||c==="\t"||c==="\r"){this.advance();continue;}
      if(c==="\n"||c===";"){this.tokens.push({type:"NEWLINE",value:"\\n",line:this.line,column:this.column});this.advance();if(c==="\n"){this.line++;this.column=1;}continue;}
      if(c==="#"){while(!this.done()&&this.peek()!=="\n")this.advance();continue;}
      if(c==='"'){this.string();continue;}
      if(/[0-9]/.test(c)){this.number();continue;}
      if(/[A-Za-z_]/.test(c)){this.identifier();continue;}
      const two=c+this.peek(1);
      if(["==","!=","<=",">=","+=","-=","*=","/=",":=","=>",".."].includes(two)){this.add("OP",two);this.advance();this.advance();continue;}
      if("+-*/%^=<>!()[],.:{}?".includes(c)){this.add("OP",c);this.advance();continue;}
      throw this.error("Unexpected character "+JSON.stringify(c));
    }
    this.tokens.push({type:"EOF",value:null,line:this.line,column:this.column});return this.tokens;
  }
  string(){
    const line=this.line,column=this.column;this.advance();let value="";
    while(!this.done()&&this.peek()!=='"'){
      const c=this.advance();
      if(c==="\n")throw this.error("String cannot cross a line");
      if(c==="\\"){if(this.done())throw this.error("Unterminated escape sequence");const n=this.advance();const map={n:"\n",t:"\t",r:"\r",'"':'"',"\\":"\\"};value+=map[n]??n;}
      else value+=c;
    }
    if(this.done())throw this.error("Unterminated string");this.advance();this.tokens.push({type:"STRING",value,line,column});
  }
  number(){
    const line=this.line,column=this.column;let s="";
    while(!this.done()&&/[0-9]/.test(this.peek()))s+=this.advance();
    if(this.peek()==="."&&/[0-9]/.test(this.peek(1))){s+=this.advance();while(!this.done()&&/[0-9]/.test(this.peek()))s+=this.advance();}
    const value=Number(s);if(!Number.isFinite(value))throw this.error("Number is out of range");
    this.tokens.push({type:"NUMBER",value,line,column});
  }
  identifier(){
    const line=this.line,column=this.column;let s="";
    while(!this.done()&&/[A-Za-z0-9_]/.test(this.peek()))s+=this.advance();
    const words=["value","speak","if","then","else","end","while","do","true","false","null","and","or","not","fn","return","import","as","export","type","class","for","in","try","catch","finally","throw","break","continue","extends","super","async","await","map","new"];
    this.tokens.push({type:words.includes(s)?"KEYWORD":"IDENT",value:s,line,column});
  }
  add(type,value){this.tokens.push({type,value,line:this.line,column:this.column});}
  peek(n=0){return this.source[this.index+n]??"\0";}
  advance(){const c=this.source[this.index++];this.column++;return c;}
  done(){return this.index>=this.source.length;}
  error(message){return new SyntaxError(`ASTRA ${this.line}:${this.column}: ${message}`);}
}
