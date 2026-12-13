const BUILTINS=new Set(["number","string","boolean","null","array","list","map","Map","function","any","task","promise"]);
function splitTypes(source){
  const out=[];let depth=0,start=0;
  for(let i=0;i<source.length;i++){if(source[i]==="<")depth++;else if(source[i]===">")depth--;else if(source[i]===","&&depth===0){out.push(source.slice(start,i).trim());start=i+1;}}
  out.push(source.slice(start).trim());return out;
}
export class TypeChecker {
  constructor(){this.errors=[];this.global=new Map();this.aliases=new Map();this.classes=new Map();this.functionReturns=new Map();}
  cloneScope(scope){const copy=new Map(scope);copy.readonly=new Set(scope.readonly??[]);return copy;}
  check(program){
    this.errors=[];this.global=new Map();this.aliases=new Map();this.classes=new Map();this.functionReturns=new Map();
    for(const node of program.body){
      if(node.type==="Function")this.global.set(node.name,{kind:"function",node});
      if(node.type==="Class"){this.classes.set(node.name,node);this.global.set(node.name,{kind:"class",node});}
      if(node.type==="TypeAlias")this.aliases.set(node.name,node.target);
      if(node.type==="Import")this.global.set(node.name,{kind:"module"});
    }
    const scope=this.cloneScope(this.global);
    this.block(program.body,scope,{returnType:null,inFunction:false,generics:new Set(),loop:0,superType:null});
    if(this.errors.length){const err=new Error("ASTRA type check failed:\n"+this.errors.map(e=>"  "+e).join("\n"));err.diagnostics=this.errors;throw err;}
    return{ok:true,checked:program.body.length,errors:[]};
  }
  error(node,message){
    const line=node?.line??node?.token?.line,column=node?.column??node?.token?.column;
    const position=line?("line "+line+(column?", column "+column:"")+": "):"";
    this.errors.push(position+message);
  }
  canonical(type){
    if(typeof type!=="string")return"any";
    let value=type,seen=new Set();
    while(this.aliases.has(value)&&!seen.has(value)){seen.add(value);value=this.aliases.get(value);}
    return value;
  }
  compatible(actual,expected){
    actual=this.canonical(actual);expected=this.canonical(expected);
    const normalize=type=>typeof type==="string"?type.replace(/^(list|array)(?=<|$)/,"array").replace(/^(promise|task)(?=<|$)/,"task").replace(/^(Map|map)(?=<|$)/,"map"):type;
    actual=normalize(actual);expected=normalize(expected);
    if(!actual||!expected||actual==="any"||expected==="any"||actual===expected)return true;
    const ag=actual.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/),eg=expected.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(ag&&eg&&ag[1].toLowerCase()===eg[1].toLowerCase()){
      const aa=splitTypes(ag[2]),ea=splitTypes(eg[2]);
      return aa.length===ea.length&&ea.every((t,i)=>this.compatible(aa[i],t));
    }
    if((actual==="map"||actual==="Map")&&(expected==="map"||expected==="Map"))return true;
    if(actual.startsWith("array<")&&expected==="array")return true;
    if(actual.startsWith("map<")&&(expected==="map"||expected==="Map"))return true;
    if(eg&&eg[1].toLowerCase()==="array"&&actual==="array")return true;
    if(eg&&eg[1].toLowerCase()==="array"&&actual.startsWith("array<"))return true;
    if(eg&&eg[1].toLowerCase()==="map"&&actual==="map")return true;
    if(eg&&eg[1].toLowerCase()==="map"&&actual.startsWith("map<"))return true;
    if(typeof actual==="string"&&typeof expected==="string"&&this.classes.has(actual)&&this.classes.has(expected)){
      let p=this.classes.get(actual).parent,guard=0;
      while(p&&guard++<100){if(p===expected)return true;p=this.classes.get(p)?.parent??null;}
    }
    return false;
  }
  isGeneric(type,ctx){return typeof type==="string"&&ctx.generics.has(type);}
  isAbrupt(node){
    if(["Return","Throw","Break","Continue"].includes(node?.type))return true;
    if(node?.type==="If")return node.alternate.length>0&&this.blockAbrupt(node.consequent)&&this.blockAbrupt(node.alternate);
    if(node?.type==="Try"){
      if(this.blockAbrupt(node.finalizer))return true;
      return this.blockAbrupt(node.body)&&(!node.handler||this.blockAbrupt(node.handler.body));
    }
    return false;
  }
  blockAbrupt(nodes){return nodes.some(node=>this.isAbrupt(node));}
  exitsFunction(node){
    if(node?.type==="Return"||node?.type==="Throw")return true;
    if(node?.type==="If")return node.alternate.length>0&&node.consequent.length>0&&node.alternate.length>0&&this.blockExitsFunction(node.consequent)&&this.blockExitsFunction(node.alternate);
    if(node?.type==="Try"){
      if(this.blockExitsFunction(node.finalizer))return true;
      return this.blockExitsFunction(node.body)&&(!node.handler||this.blockExitsFunction(node.handler.body));
    }
    return false;
  }
  blockExitsFunction(nodes){return nodes.some(node=>this.exitsFunction(node));}
  unifyGeneric(pattern,actual,generics,bindings,node){
    if(typeof pattern!=="string"||typeof actual!=="string")return;
    if(generics.has(pattern)){
      const previous=bindings.get(pattern);
      if(previous&&!this.compatible(actual,previous)&&!this.compatible(previous,actual)){
        this.error(node,"Generic type "+pattern+" has conflicting argument types "+previous+" and "+actual);
      }else if(!previous||previous==="any")bindings.set(pattern,actual);
      return;
    }
    const expected=pattern.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    const received=actual.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(!expected||!received||expected[1].toLowerCase()!==received[1].toLowerCase())return;
    const expectedArgs=splitTypes(expected[2]),receivedArgs=splitTypes(received[2]);
    if(expectedArgs.length!==receivedArgs.length)return;
    for(let i=0;i<expectedArgs.length;i++)this.unifyGeneric(expectedArgs[i],receivedArgs[i],generics,bindings,node);
  }
  substituteGenerics(type,bindings){
    if(typeof type!=="string")return"any";
    if(bindings.has(type))return this.substituteGenerics(bindings.get(type),new Map());
    const generic=type.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(!generic)return type;
    return generic[1]+"<"+splitTypes(generic[2]).map(part=>this.substituteGenerics(part,bindings)).join(",")+">";
  }
  checkCallArguments(declaration,args,node,receiverOffset=0){
    const params=declaration.params.slice(receiverOffset);
    const required=params.filter(parameter=>!parameter.hasDefault).length;
    if(args.length<required||args.length>params.length){
      const expected=required===params.length?String(required):required+"-"+params.length;
      this.error(node,"Function "+declaration.name+" expects "+expected+" arguments");
    }
    const generics=new Set(declaration.typeParams??[]),bindings=new Map();
    for(let i=0;i<Math.min(args.length,params.length);i++){
      if(params[i].annotation)this.unifyGeneric(params[i].annotation,args[i],generics,bindings,node);
    }
    for(let i=0;i<Math.min(args.length,params.length);i++){
      if(!params[i].annotation)continue;
      const expected=this.substituteGenerics(params[i].annotation,bindings);
      if(!this.compatible(args[i],expected))this.error(node,"Argument "+params[i].name+" expects "+expected+", got "+args[i]);
    }
    return bindings;
  }
  findClassMethod(className,name){
    let current=this.classes.get(className),guard=0;
    while(current&&guard++<100){
      const method=current.methods.find(item=>item.name===name);
      if(method)return method;
      current=current.parent?this.classes.get(current.parent):null;
    }
    return null;
  }
  statement(n,scope,ctx){
    switch(n.type){
      case "Declare":{
        const actual=this.expression(n.value,scope,ctx);
        if(n.annotation&&!this.isGeneric(n.annotation,ctx)&&!this.compatible(actual,n.annotation))this.error(n,"Cannot assign "+actual+" to "+n.annotation);
        scope.set(n.name,n.annotation??actual);if(!scope.readonly)scope.readonly=new Set();scope.readonly.delete(n.name);if(n.constant)scope.readonly.add(n.name);break;
      }
      case "Speak":this.expression(n.value,scope,ctx);break;
      case "AssignTarget":{
        const target=this.expression(n.target,scope,ctx),value=this.expression(n.value,scope,ctx);
        if(n.target.type==="Variable"){const expected=scope.get(n.target.name);if(scope.readonly?.has(n.target.name))this.error(n,"Cannot reassign constant "+n.target.name);if(expected&&!this.isGeneric(expected,ctx)&&!this.compatible(value,expected))this.error(n,"Cannot assign "+value+" to "+expected);}
        else if(n.target.type==="Index"){if(typeof target==="string"&&target!=="any"&&!target.startsWith("array")&&!target.startsWith("map"))this.error(n,"Indexed assignment requires an array or map");}
        break;
      }
      case "If":this.expression(n.test,scope,ctx);this.block(n.consequent,this.cloneScope(scope),ctx);this.block(n.alternate,this.cloneScope(scope),ctx);break;
      case "While":this.expression(n.test,scope,ctx);this.block(n.body,this.cloneScope(scope),{...ctx,loop:ctx.loop+1});break;
      case "For":{
        const t=this.expression(n.iterable,scope,ctx);
        const typeName=typeof t==="string"?t:"any";
        const item=typeName==="string"?"string":typeName.startsWith("array<")?typeName.slice(6,-1):typeName.startsWith("map<")?splitTypes(typeName.slice(4,-1))[0]:"any";
        if(!["string","any"].includes(typeName)&&!typeName.startsWith("array")&&!typeName.startsWith("map"))this.error(n,"for requires an array, string, or map");
        const s=this.cloneScope(scope);s.readonly.delete(n.name);s.set(n.name,item);this.block(n.body,s,{...ctx,loop:ctx.loop+1});break;
      }
      case "Function":this.functionNode(n,scope);break;
      case "Class":{
        const classScope=this.cloneScope(scope);classScope.set("self",n.name);
        if(n.parent)classScope.set("super",n.parent);
        for(const method of n.methods)this.functionNode(method,classScope,n.name,n.parent);
        break;
      }
      case "Return":
        if(!ctx.inFunction)this.error(n,"return outside a function");
        else{
          const t=this.expression(n.value,scope,ctx);
          if(ctx.returnTypes)ctx.returnTypes.push({node:n,type:t});
          else if(!this.compatible(t,ctx.returnType))this.error(n,"Return type "+t+" does not match "+ctx.returnType);
        }
        break;
      case "Throw":this.expression(n.value,scope,ctx);break;
      case "Break":case "Continue":if(!ctx.loop)this.error(n,n.type.toLowerCase()+" outside a loop");break;
      case "Try":{
        this.block(n.body,this.cloneScope(scope),ctx);
        if(n.handler){const s=this.cloneScope(scope);s.set(n.handler.name,"string");this.block(n.handler.body,s,ctx);}
        this.block(n.finalizer,this.cloneScope(scope),ctx);break;
      }
      case "TypeAlias":if(!BUILTINS.has(n.target)&&!this.classes.has(n.target)&&!this.aliases.has(n.target)&&!n.target.includes("<"))this.error(n,"Unknown type "+n.target);break;
      case "Import":break;
      case "ExpressionStatement":this.expression(n.expression,scope,ctx);break;
      default:this.error(n,"Unsupported statement "+n.type);
    }
  }
  block(nodes,scope,ctx){
    let terminated=false;
    for(const node of nodes){
      if(terminated)this.error(node,"Unreachable code");
      this.statement(node,scope,ctx);
      if(this.isAbrupt(node))terminated=true;
    }
    return terminated;
  }
  functionNode(n,parent,className=null,parentClass=null){
    const scope=this.cloneScope(parent),generics=new Set(n.typeParams??[]),returns=[];
    if(className){scope.readonly.delete("self");scope.set("self",className);}
    if(parentClass){scope.readonly.delete("super");scope.set("super",parentClass);}
    const ctx={returnType:"any",returnTypes:returns,inFunction:true,generics,loop:0,superType:parentClass};
    for(const p of n.params){
      const defaultType=p.hasDefault?this.expression(p.defaultValue,scope,ctx):null;
      if(p.hasDefault&&p.annotation&&!this.isGeneric(p.annotation,ctx)&&!this.compatible(defaultType,p.annotation))this.error(n,"Default value for "+p.name+" has type "+defaultType+", expected "+p.annotation);
      scope.readonly.delete(p.name);scope.set(p.name,p.annotation??defaultType??"any");
    }
    this.block(n.body,scope,ctx);
    if(n.returnType&&!this.blockExitsFunction(n.body))this.error(n,"Function "+n.name+" may complete without returning "+n.returnType);
    let inferredReturn=returns.length?null:"null";
    for(const returned of returns){
      const actual=returned.type;
      if(inferredReturn===null)inferredReturn=actual;
      else if(!this.compatible(actual,inferredReturn)&&!this.compatible(inferredReturn,actual)){
        this.error(returned.node,"Function "+n.name+" has inconsistent return types "+inferredReturn+" and "+actual);
        inferredReturn="any";
      }else if(this.compatible(inferredReturn,actual)&&!this.compatible(actual,inferredReturn)){
        inferredReturn=actual;
      }
      if(n.returnType&&!this.compatible(actual,n.returnType))this.error(returned.node,"Return type "+actual+" does not match "+n.returnType);
    }
    const resolvedReturn=n.returnType??inferredReturn??"null";
    this.functionReturns.set(n,resolvedReturn);
  }
  classFieldType(className,field){
    let cl=this.classes.get(className),guard=0;
    while(cl&&guard++<100){
      for(const method of cl.methods)for(const stmt of method.body??[]){
        if(stmt.type==="AssignTarget"&&stmt.target.type==="Member"&&stmt.target.object.type==="Variable"&&stmt.target.object.name==="self"&&stmt.target.property===field)return this.expressionShallow(stmt.value,method.params);
      }
      cl=cl.parent?this.classes.get(cl.parent):null;
    }
    return"any";
  }
  expressionShallow(node,params){
    if(node.type==="Literal")return node.value===null?"null":typeof node.value;
    const param=params?.find(p=>p.name===node.name);return param?.annotation??"any";
  }
  expression(n,scope,ctx){
    switch(n.type){
      case "Literal":return n.value===null?"null":typeof n.value;
      case "Variable":{
        if(!scope.has(n.name)){this.error(n,"Unknown identifier "+n.name);return"any";}
        const value=scope.get(n.name);return value?.kind==="function"?value:value??"any";
      }
      case "Super":return ctx.superType??"any";
      case "Await":{
        const t=this.expression(n.value,scope,ctx);
        return typeof t==="string"&&t.startsWith("task<")?t.slice(5,-1):"any";
      }
      case "Unary":{
        const valueType=this.expression(n.value,scope,ctx);
        if(n.op==="not")return"boolean";
        if(!this.compatible(valueType,"number"))this.error(n,"Unary operator "+n.op+" expects number, got "+valueType);
        return"number";
      }
      case "Binary":{
        const a=this.expression(n.left,scope,ctx),b=this.expression(n.right,scope,ctx);
        if(["==","!="].includes(n.op))return"boolean";
        if(["<","<=",">",">="].includes(n.op)){
          if(!this.compatible(a,b)&&!this.compatible(b,a))this.error(n,"Cannot compare different types "+a+" and "+b);
          return"boolean";
        }
        if(["and","or"].includes(n.op))return"boolean";
        if(n.op==="+"&&(a==="string"||b==="string"))return"string";
        if(!this.compatible(a,"number")||!this.compatible(b,"number"))this.error(n,"Operator "+n.op+" expects numbers");
        return"number";
      }
      case "Array":{
        let item="any";
        for(const e of n.elements){const t=this.expression(e,scope,ctx);if(item==="any")item=t;else if(!this.compatible(t,item))item="any";}
        return"array<"+item+">";
      }
      case "Map":{
        let kt="any",vt="any";
        for(const e of n.entries){const k=this.expression(e.key,scope,ctx),v=this.expression(e.value,scope,ctx);if(kt==="any")kt=k;else if(!this.compatible(k,kt))kt="any";if(vt==="any")vt=v;else if(!this.compatible(v,vt))vt="any";}
        return"map<"+kt+","+vt+">";
      }
      case "Index":{
        const o=this.expression(n.object,scope,ctx),index=this.expression(n.index,scope,ctx);
        if(typeof o!=="string")return"any";
        if(o.startsWith("array<"))return o.slice(6,-1);
        if(o.startsWith("map<")){const args=splitTypes(o.slice(4,-1));if(args[0]&&!this.compatible(index,args[0]))this.error(n,"Map key type "+index+" does not match "+args[0]);return args[1]??"any";}
        if(o==="array"||o==="map"||o==="string")return o==="string"?"string":"any";
        return"any";
      }
      case "Member":{
        const obj=this.expression(n.object,scope,ctx);
        if(typeof obj!=="string")return"any";
        if((obj==="array"||obj.startsWith("array<"))&&n.property==="length")return"number";
        if((obj==="string"||(typeof obj==="string"&&obj.startsWith("string<")))&&n.property==="length")return"number";
        if(obj==="map"||obj==="Map"||(typeof obj==="string"&&obj.startsWith("map<")) )if(["size","length"].includes(n.property))return"number";
        if(this.classes.has(obj)){
          let cl=this.classes.get(obj),guard=0;
          while(cl&&guard++<100){const method=cl.methods.find(m=>m.name===n.property);if(method)return{kind:"method",node:method};cl=cl.parent?this.classes.get(cl.parent):null;}
          return this.classFieldType(obj,n.property);
        }
        return"any";
      }
      case "Call":{
        const callee=this.expression(n.callee,scope,ctx),args=n.args.map(a=>this.expression(a,scope,ctx));
        if(callee?.kind==="function"){
          const d=callee.node,bindings=this.checkCallArguments(d,args,n,0);
          const ret=this.substituteGenerics(d.returnType??this.functionReturns.get(d)??"any",bindings);
          return d.async?"task<"+ret+">":ret;
        }
        if(callee?.kind==="method"){
          const d=callee.node,bindings=this.checkCallArguments(d,args,n,1);
          const ret=this.substituteGenerics(d.returnType??this.functionReturns.get(d)??"any",bindings);
          return d.async?"task<"+ret+">":ret;
        }
        if(callee?.kind==="class"){
          const initializer=this.findClassMethod(callee.node.name,"init");
          if(initializer)this.checkCallArguments(initializer,args,n,1);
          else if(args.length)this.error(n,"Class "+callee.node.name+" takes no arguments");
          return callee.node.name;
        }
        return"any";
      }
      default:this.error(n,"Unsupported expression "+n.type);return"any";
    }
  }
}
