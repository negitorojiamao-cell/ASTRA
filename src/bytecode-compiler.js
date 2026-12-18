export class BytecodeCompiler {
  constructor(options={}){this.instructions=[];this.loops=[];this.iteratorCounter=0;this.scopeDepth=0;this.functionDepth=0;this.activeTryDepth=0;this.tryStack=[];this.currentLocation=null;this.defaultFilePath=options.filePath??options.sourceFile??null;this.filePath=this.defaultFilePath;}
  emit(op,...args){
    const instruction={op,args};
    if(this.currentLocation)instruction.source={line:this.currentLocation.line,column:this.currentLocation.column,...(this.filePath?{filePath:this.filePath}:{})};
    this.instructions.push(instruction);return this.instructions.length-1;
  }
  patch(at,argIndex,value){this.instructions[at].args[argIndex]=value;}
  emitScopeUnwind(targetDepth){for(let d=this.scopeDepth;d>targetDepth;d--)this.emit("EXIT_SCOPE");}
  beginTry(target,finalizer=null){
    const at=this.emit(finalizer?.length?"TRY_BEGIN_FINALLY":"TRY_BEGIN",target);
    this.tryStack.push({finalizer,scopeDepth:this.scopeDepth});
    this.activeTryDepth++;
    return at;
  }
  endTry(){
    if(this.activeTryDepth<=0||!this.tryStack.length)throw new Error("ASTRA VM compile error: exception handler stack underflow");
    this.emit("TRY_END");
    this.tryStack.pop();
    this.activeTryDepth--;
  }
  emitControlTransfer(targetDepth=0,targetScopeDepth=null){
    const savedStack=this.tryStack,savedDepth=this.activeTryDepth,originalScopeDepth=this.scopeDepth;
    for(let i=savedStack.length-1;i>=targetDepth;i--){
      this.emit("TRY_END");
      this.activeTryDepth--;
      const handler=savedStack[i];
      if(handler?.finalizer?.length){
        this.emitScopeUnwind(handler.scopeDepth);
        this.scopeDepth=handler.scopeDepth;
        this.tryStack=savedStack.slice(0,i);
        for(const child of handler.finalizer)this.statement(child);
      }
    }
    if(targetScopeDepth!==null){
      this.emitScopeUnwind(targetScopeDepth);
    }
    this.scopeDepth=originalScopeDepth;
    this.tryStack=savedStack;
    this.activeTryDepth=savedDepth;
  }
  emitParameterDefaults(params){
    for(const parameter of params){
      if(!parameter.hasDefault)continue;
      this.emit("LOAD",parameter.name);
      this.emit("IS_MISSING");
      const supplied=this.emit("JUMP_IF_FALSE",null);
      this.expression(parameter.defaultValue);
      this.emit("STORE",parameter.name);
      this.patch(supplied,0,this.instructions.length);
    }
  }
  compile(program,options={}){
    this.filePath=options.filePath??options.sourceFile??program?.filePath??this.defaultFilePath;
    this.instructions=[];this.loops=[];this.iteratorCounter=0;this.scopeDepth=0;this.functionDepth=0;this.activeTryDepth=0;this.tryStack=[];this.currentLocation=null;
    const body=program.body??[];
    const aliases=body.filter(node=>node.type==="TypeAlias");
    const imports=body.filter(node=>node.type==="Import");
    const functions=body.filter(node=>node.type==="Function");
    const classNodes=new Map();
    for(const node of body)if(node.type==="Class"){
      if(classNodes.has(node.name))throw new Error("ASTRA VM compile error: duplicate class "+node.name);
      classNodes.set(node.name,node);
    }
    const orderedClasses=[],state=new Map();
    const visitClass=name=>{
      const status=state.get(name)??0;
      if(status===2)return;
      if(status===1)throw new Error("ASTRA VM compile error: circular class inheritance involving "+name);
      const node=classNodes.get(name);if(!node)return;
      state.set(name,1);
      if(node.parent&&classNodes.has(node.parent))visitClass(node.parent);
      state.set(name,2);orderedClasses.push(node);
    };
    for(const name of classNodes.keys())visitClass(name);
    // The type checker exposes top-level declarations before checking statements.
    // Emit the same declaration prelude so both execution engines share that rule.
    for(const node of [...aliases,...imports,...functions,...orderedClasses])this.statement(node);
    const hoisted=new Set([...aliases,...imports,...functions,...orderedClasses]);
    for(const node of body)if(!hoisted.has(node))this.statement(node);
    this.emit("HALT");return this.instructions;
  }
  statement(node){
    const previous=this.currentLocation;
    this.currentLocation={line:node.line??previous?.line??null,column:node.column??previous?.column??null};
    try{switch(node.type){
      case "Declare":
        this.expression(node.value);
        if(node.annotation)this.emit(node.constant?"DECLARE_TYPED_CONST":"DECLARE_TYPED",node.name,node.annotation);
        else this.emit(node.constant?"DECLARE_CONST":"DECLARE",node.name);
        return;
      case "Function":{
        const skip=this.emit("JUMP",null),entry=this.instructions.length;
        const previousLoops=this.loops,previousDepth=this.scopeDepth,previousFunctionDepth=this.functionDepth,previousTryDepth=this.activeTryDepth,previousTryStack=this.tryStack;
        this.loops=[];this.scopeDepth=0;this.functionDepth++;this.activeTryDepth=0;this.tryStack=[];
        this.emitParameterDefaults(node.params);
        for(const child of node.body)this.statement(child);
        this.emit("CONST",null);this.emit("RETURN");
        const end=this.instructions.length;
        this.loops=previousLoops;this.scopeDepth=previousDepth;this.functionDepth=previousFunctionDepth;this.activeTryDepth=previousTryDepth;this.tryStack=previousTryStack;
        this.patch(skip,0,end);
        const metadata={params:node.params.map(p=>({name:p.name,hasDefault:Boolean(p.hasDefault),annotation:p.annotation??null})),returnType:node.returnType??null,typeParams:[...(node.typeParams??[])]};
        this.emit(node.async?"MAKE_ASYNC_FUNCTION":"MAKE_FUNCTION",node.name,entry,end,metadata);
        this.emit("DECLARE",node.name);return;
      }
      case "Class":{
        const skip=this.emit("JUMP",null),methods=[];
        const saved={loops:this.loops,scopeDepth:this.scopeDepth,functionDepth:this.functionDepth,tryDepth:this.activeTryDepth,tryStack:this.tryStack};
        this.loops=[];this.scopeDepth=0;this.activeTryDepth=0;this.tryStack=[];
        for(const method of node.methods){
          const entry=this.instructions.length;
          this.functionDepth++;
          this.emitParameterDefaults(method.params);
          for(const child of method.body)this.statement(child);
          this.emit("CONST",null);this.emit("RETURN");
          this.functionDepth--;
          const end=this.instructions.length;
          const params=method.params.map(p=>({name:p.name,hasDefault:Boolean(p.hasDefault),annotation:p.annotation??null}));
          methods.push({name:method.name,entry,end,async:Boolean(method.async),params,returnType:method.returnType??null,typeParams:[...(method.typeParams??[])]});
        }
        this.loops=saved.loops;this.scopeDepth=saved.scopeDepth;this.functionDepth=saved.functionDepth;this.activeTryDepth=saved.tryDepth;this.tryStack=saved.tryStack;
        this.patch(skip,0,this.instructions.length);
        this.emit("MAKE_CLASS",node.name,node.parent,methods);
        this.emit("DECLARE",node.name);return;
      }
      case "Return":
        if(this.functionDepth===0)throw this.unsupported("statement","return outside a function");
        this.expression(node.value);this.emitControlTransfer(0);this.emit("RETURN");return;
      case "Throw":
        this.expression(node.value);this.emit("THROW");return;
      case "Import":
        this.emit("IMPORT",node.source,node.name);return;
      case "TypeAlias":
        this.emit("TYPE_ALIAS",node.name,node.target);return;
      case "Try":{
        if(!node.finalizer.length){
          if(!node.handler)throw this.unsupported("try statement","finally-only try");
          const begin=this.beginTry(null);
          for(const child of node.body)this.statement(child);
          this.endTry();
          const skipCatch=this.emit("JUMP",null),catchTarget=this.instructions.length;
          this.patch(begin,0,catchTarget);
          this.emit("ENTER_SCOPE");this.scopeDepth++;
          this.emit("DECLARE",node.handler.name);
          for(const child of node.handler.body)this.statement(child);
          this.emit("EXIT_SCOPE");this.scopeDepth--;
          this.patch(skipCatch,0,this.instructions.length);
          return;
        }
        const outer=this.beginTry(null,node.finalizer);
        if(node.handler){
          const inner=this.beginTry(null);
          for(const child of node.body)this.statement(child);
          this.endTry();
          const skipCatch=this.emit("JUMP",null),catchTarget=this.instructions.length;
          this.patch(inner,0,catchTarget);
          this.emit("ENTER_SCOPE");this.scopeDepth++;
          this.emit("DECLARE",node.handler.name);
          for(const child of node.handler.body)this.statement(child);
          this.emit("EXIT_SCOPE");this.scopeDepth--;
          this.patch(skipCatch,0,this.instructions.length);
        }else{
          for(const child of node.body)this.statement(child);
        }
        this.endTry();
        for(const child of node.finalizer)this.statement(child);
        const skipExceptional=this.emit("JUMP",null),exceptionTarget=this.instructions.length;
        this.patch(outer,0,exceptionTarget);
        for(const child of node.finalizer)this.statement(child);
        this.emit("THROW");
        this.patch(skipExceptional,0,this.instructions.length);
        return;
      }
      case "Speak":this.expression(node.value);this.emit("PRINT");return;
      case "AssignTarget":
        if(node.target.type==="Variable"){if(node.op!=="="){this.emit("LOAD",node.target.name);this.expression(node.value);this.emit("BINARY",node.op[0]);}else this.expression(node.value);this.emit("STORE",node.target.name);return;}
        if(node.target.type==="Index"&&node.op==="="){this.expression(node.target.object);this.expression(node.target.index);this.expression(node.value);this.emit("SET_INDEX");return;}
        if(node.target.type==="Member"){
          this.expression(node.target.object);
          if(node.op!=="="){this.emit("DUP");this.emit("GET_MEMBER",node.target.property);this.expression(node.value);this.emit("BINARY",node.op[0]);}
          else this.expression(node.value);
          this.emit("SET_MEMBER",node.target.property);return;
        }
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
        const loop={breaks:[],continues:[],breakScopeDepth:loopScopeDepth,continueScopeDepth:loopScopeDepth,continueTarget:start,iteratorId:null,tryDepth:this.activeTryDepth};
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
        const loop={breaks:[],continues:[],breakScopeDepth:outerDepth,continueScopeDepth:outerDepth+1,continueTarget:null,iteratorId,tryDepth:this.activeTryDepth};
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
        this.emitControlTransfer(loop.tryDepth,loop.breakScopeDepth);
        if(loop.iteratorId!==null)this.emit("ITER_DROP",loop.iteratorId);
        loop.breaks.push(this.emit("JUMP",null));return;
      }
      case "Continue":{
        const loop=this.loops[this.loops.length-1];if(!loop)throw new Error("ASTRA VM compile error: continue outside loop");
        this.emitControlTransfer(loop.tryDepth,loop.continueScopeDepth);
        loop.continues.push(this.emit("JUMP",null));return;
      }
      default:throw this.unsupported("statement",node.type);
    }}finally{this.currentLocation=previous;}
  }
  expression(node){
    const previous=this.currentLocation;
    this.currentLocation={line:node.line??previous?.line??null,column:node.column??previous?.column??null};
    try{switch(node.type){
      case "Literal":this.emit("CONST",node.value);return;
      case "Await":this.expression(node.value);this.emit("AWAIT");return;
      case "Variable":this.emit("LOAD",node.name);return;
      case "Super":this.emit("LOAD","super");return;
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
      case "Call":this.expression(node.callee);for(const arg of node.args)this.expression(arg);this.emit("CALL",node.args.length);return;
      default:throw this.unsupported("expression",node.type);
    }}finally{this.currentLocation=previous;}
  }
  unsupported(kind,type){
    const location=this.currentLocation;
    const prefix=Number.isInteger(location?.line)?"ASTRA "+location.line+":"+(Number.isInteger(location.column)?location.column:1)+": ":"";
    return new Error(prefix+"ASTRA VM compile error: unsupported "+kind+" '"+type+"' in this VM version");
  }
}
const VM_MISSING_ARGUMENT=Symbol("ASTRA_VM_MISSING_ARGUMENT");
