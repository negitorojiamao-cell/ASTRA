const BUILTINS=new Set(["number","string","boolean","null","array","list","map","Map","function","any","task","promise"]);
function splitTypes(source){
  const out=[];let depth=0,start=0;
  for(let i=0;i<source.length;i++){if(source[i]==="<")depth++;else if(source[i]===">")depth--;else if(source[i]===","&&depth===0){out.push(source.slice(start,i).trim());start=i+1;}}
  out.push(source.slice(start).trim());return out;
}
function splitUnionTypes(source){
  const out=[];let angle=0,round=0,start=0;
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(c==="<")angle++;else if(c===">")angle--;else if(c==="(")round++;else if(c===")")round--;
    else if(c==="|"&&angle===0&&round===0){out.push(source.slice(start,i).trim());start=i+1;}
  }
  out.push(source.slice(start).trim());return out;
}
export class TypeChecker {
  constructor(){this.errors=[];this.global=new Map();this.aliases=new Map();this.aliasNodes=new Map();this.classes=new Map();this.functionReturns=new Map();this.inferenceMode=false;}
  cloneScope(scope){
    const copy=new Map(scope);
    copy.readonly=new Set(scope.readonly??[]);
    copy.declared=new Set();
    copy.hoisted=new Set();
    return copy;
  }
  check(program){
    this.errors=[];this.global=new Map();this.aliases=new Map();this.aliasNodes=new Map();this.classes=new Map();this.functionReturns=new Map();this.inferenceMode=false;
    this.global.set("random",{kind:"function",node:{name:"random",params:[],returnType:"number",typeParams:[]}});
    const topLevelValues=new Map([["random",null]]);
    for(const node of program.body){
      const name=["Declare","Function","Class","Import"].includes(node.type)?node.name:null;
      if(name){
        if(topLevelValues.has(name))this.error(node,"Duplicate declaration "+name);
        else topLevelValues.set(name,node);
      }
      if(node.type==="Function"&&!this.global.has(node.name))this.global.set(node.name,{kind:"function",node});
      if(node.type==="Class"){
        if(!this.classes.has(node.name))this.classes.set(node.name,node);
        if(!this.global.has(node.name))this.global.set(node.name,{kind:"class",node});
      }
      if(node.type==="TypeAlias"){
        if(this.aliases.has(node.name))this.error(node,"Duplicate type alias "+node.name);
        else{this.aliases.set(node.name,node.target);this.aliasNodes.set(node.name,node);}
      }
      if(node.type==="Import"&&!this.global.has(node.name))this.global.set(node.name,{kind:"module"});
    }
    for(const [name,node] of this.aliasNodes)if(this.classes.has(name))this.error(node,"Type alias "+name+" conflicts with a class");
    this.validateAliasCycles();
    const scope=this.cloneScope(this.global);
    scope.declared=new Set(this.global.keys());
    scope.readonly.add("random");
    scope.hoisted=new Set(this.global.keys());
    const inferenceFunctions=[];
    for(const node of program.body){
      if(node.type==="Function")inferenceFunctions.push({node,parent:scope});
      else if(node.type==="Class"){
        const classScope=this.cloneScope(scope);
        classScope.set("self",node.name);
        if(node.parent)classScope.set("super",node.parent);
        for(const method of node.methods)inferenceFunctions.push({
          node:method,parent:classScope,className:node.name,parentClass:node.parent
        });
      }
    }
    const declarationErrors=this.errors.slice();
    const inferencePasses=Math.max(1,inferenceFunctions.length+1);
    const inferFunction=item=>this.functionNode(item.node,item.parent,item.className??null,item.parentClass??null);
    this.inferenceMode=true;
    for(let pass=0;pass<inferencePasses;pass++){
      const previous=[...this.functionReturns.values()].join("\\0");
      this.errors=[];
      for(const item of [...inferenceFunctions].reverse())inferFunction(item);
      for(const item of inferenceFunctions)inferFunction(item);
      const next=[...this.functionReturns.values()].join("\\0");
      if(next===previous)break;
    }
    this.inferenceMode=false;
    this.errors=declarationErrors;
    this.block(program.body,scope,{returnType:null,inFunction:false,generics:new Set(),loop:0,superType:null,narrowings:new Map()});
    this.validateClassHierarchy();
    if(this.errors.length){const err=new Error("ASTRA type check failed:\n"+this.errors.map(e=>"  "+e).join("\n"));err.diagnostics=this.errors;throw err;}
    return{ok:true,checked:program.body.length,errors:[]};
  }
  error(node,message){
    const line=node?.line??node?.token?.line,column=node?.column??node?.token?.column;
    const position=line?("line "+line+(column?", column "+column:"")+": "):"";
    this.errors.push(position+message);
  }
  validateAliasCycles(){
    const state=new Map();
    const visitType=type=>{
      if(typeof type!=="string")return;
      const union=splitUnionTypes(type);
      if(union.length>1){for(const part of union)visitType(part);return;}
      const match=type.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:<(.+)>)?$/);
      if(!match)return;
      if(this.aliases.has(match[1]))visitAlias(match[1]);
      if(match[2])for(const part of splitTypes(match[2]))visitType(part);
    };
    const visitAlias=name=>{
      const status=state.get(name)??0;
      if(status===2)return;
      if(status===1){this.error(this.aliasNodes.get(name),"Circular type alias involving "+name);return;}
      state.set(name,1);
      visitType(this.aliases.get(name));
      state.set(name,2);
    };
    for(const name of this.aliases.keys())visitAlias(name);
  }
  typeName(type){
    if(typeof type==="string")return type;
    if(type?.kind==="function"||type?.kind==="method"||type?.kind==="builtin")return "function";
    if(type?.kind==="class")return type.node?.name??"function";
    return "any";
  }
  sameType(left,right){
    left=this.canonical(this.typeName(left));right=this.canonical(this.typeName(right));
    const normalize=type=>typeof type==="string"?type.replace(/^(list|array)(?=<|$)/,"array").replace(/^(Map|map)(?=<|$)/,"map").replace(/^(promise|task)(?=<|$)/,"task"):type;
    left=normalize(left);right=normalize(right);
    if(left===right)return true;
    if(typeof left!=="string"||typeof right!=="string")return false;
    const leftUnion=splitUnionTypes(left),rightUnion=splitUnionTypes(right);
    if(leftUnion.length>1||rightUnion.length>1){
      if(leftUnion.length!==rightUnion.length)return false;
      return leftUnion.every(part=>rightUnion.some(other=>this.sameType(part,other)));
    }
    const a=left.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/),b=right.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(!a||!b||normalize(a[1])!==normalize(b[1]))return false;
    const aa=splitTypes(a[2]),bb=splitTypes(b[2]);
    return aa.length===bb.length&&aa.every((item,index)=>this.sameType(item,bb[index]));
  }
  validateTypeAnnotation(annotation,generics=new Set(),node=null){
    if(typeof annotation!=="string"||!annotation){this.error(node,"Invalid type annotation");return false;}
    const union=splitUnionTypes(annotation);
    if(union.length>1){
      if(union.some(part=>!part)||new Set(union).size!==union.length){this.error(node,"Invalid or duplicate union member in "+annotation);return false;}
      for(const part of union)this.validateTypeAnnotation(part,generics,node);
      return true;
    }
    const match=annotation.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:<(.+)>)?$/);
    if(!match){this.error(node,"Invalid type annotation "+annotation);return false;}
    const base=match[1],generic=match[2];
    if(generics.has(base)){
      if(generic)this.error(node,"Generic type parameter "+base+" cannot take type arguments");
      return !generic;
    }
    if(!BUILTINS.has(base)&&!this.classes.has(base)&&!this.aliases.has(base)){
      this.error(node,"Unknown type "+base);return false;
    }
    if(generic){
      const args=splitTypes(generic),arity={array:1,list:1,task:1,promise:1,map:2,Map:2}[base];
      if(arity===undefined){this.error(node,"Type "+base+" does not accept type arguments");return false;}
      if(args.length!==arity){this.error(node,"Type "+base+" expects "+arity+" type argument(s)");return false;}
      for(const arg of args)this.validateTypeAnnotation(arg,generics,node);
    }
    return true;
  }
  commonType(types){
    if(!types.length)return "never";
    const members=[];
    for(const type of types){
      if(type==="any")return "any";
      for(const raw of splitUnionTypes(this.typeName(type))){
        const next=this.canonical(raw);
        if(members.some(existing=>this.compatible(next,existing)))continue;
        for(let i=members.length-1;i>=0;i--)if(this.compatible(members[i],next))members.splice(i,1);
        members.push(next);
      }
    }
    return members.length?members.join(" | "):"any";
  }
  builtinMethod(receiver,name){
    const method=(owner,params,returnType)=>({kind:"builtin",node:{name:owner+"."+name,params:[{name:"self"},...params],returnType,typeParams:[]}});
    const optional=(name,annotation)=>({name,annotation,hasDefault:true});
    const required=(name,annotation)=>({name,annotation,hasDefault:false});
    if(receiver==="string"){
      if(["upper","lower","trim"].includes(name))return method("string",[],"string");
      if(name==="includes")return method("string",[required("value","any")],"boolean");
      if(name==="split")return method("string",[optional("separator","any")],"array<string>");
      if(name==="replace")return method("string",[required("search","any"),required("replacement","any")],"string");
    }
    if(receiver==="array"||receiver==="list"||receiver.toLowerCase().startsWith("array<")||receiver.toLowerCase().startsWith("list<")){
      const generic=receiver.match(/^[A-Za-z_][A-Za-z0-9_]*<(.+)>$/);
      const item=generic?generic[1]:"any";
      if(name==="push")return method("array",[required("value",item)],"number");
      if(name==="pop")return method("array",[],item==="any"?"any":item+" | null");
      if(name==="includes")return method("array",[required("value",item)],"boolean");
      if(name==="join")return method("array",[optional("separator","any")],"string");
      if(name==="slice")return method("array",[optional("start","number"),optional("end","number")],"array<"+item+">");
    }
    if(receiver.toLowerCase()==="map"||receiver.toLowerCase().startsWith("map<")){
      const generic=receiver.match(/^[A-Za-z_][A-Za-z0-9_]*<(.+)>$/);
      const args=generic?splitTypes(generic[1]):["any","any"];
      const key=args[0]??"any",value=args[1]??"any";
      if(name==="get")return method("map",[required("key",key)],value==="any"?"any":value+" | null");
      if(name==="set")return method("map",[required("key",key),required("value",value)],"map<"+key+","+value+">");
      if(name==="has"||name==="delete")return method("map",[required("key",key)],"boolean");
      if(name==="keys")return method("map",[],"array<"+key+">");
      if(name==="values")return method("map",[],"array<"+value+">");
      if(name==="entries")return method("map",[],"array<array<any>>");
    }
    return null;
  }
  canonical(type){
    if(typeof type!=="string")return"any";
    let value=type,seen=new Set();
    while(this.aliases.has(value)&&!seen.has(value)){seen.add(value);value=this.aliases.get(value);}
    return value;
  }
  compatible(actual,expected){
    actual=this.canonical(this.typeName(actual));expected=this.canonical(this.typeName(expected));
    const normalize=type=>typeof type==="string"?type.replace(/^(list|array)(?=<|$)/,"array").replace(/^(promise|task)(?=<|$)/,"task").replace(/^(Map|map)(?=<|$)/,"map"):type;
    actual=normalize(actual);expected=normalize(expected);
    if(!actual||!expected||actual==="any"||expected==="any"||actual==="never"||actual===expected)return true;
    const actualUnion=splitUnionTypes(actual),expectedUnion=splitUnionTypes(expected);
    if(actualUnion.length>1)return actualUnion.every(part=>this.compatible(part,expected));
    if(expectedUnion.length>1)return expectedUnion.some(part=>this.compatible(actual,part));
    const ag=actual.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/),eg=expected.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
    if(ag&&eg&&ag[1].toLowerCase()===eg[1].toLowerCase()){
      const aa=splitTypes(ag[2]),ea=splitTypes(eg[2]);
      if(aa.length!==ea.length)return false;
      const mutable=["array","list","map"].includes(ag[1].toLowerCase());
      return ea.every((type,index)=>{
        if(!mutable)return this.compatible(aa[index],type);
        if(ag[1].toLowerCase()==="map"&&index===1&&type==="any")return true;
        return aa[index]==="never"||this.sameType(aa[index],type);
      });
    }
    if((actual==="map"||actual==="Map")&&(expected==="map"||expected==="Map"))return true;
    if(actual.startsWith("array<")&&expected==="array")return true;
    if(actual.startsWith("map<")&&(expected==="map"||expected==="Map"))return true;
    if(eg&&eg[1].toLowerCase()==="array"&&actual==="array")return true;
    if(eg&&eg[1].toLowerCase()==="array"&&actual.startsWith("array<"))return true;
    if(eg&&eg[1].toLowerCase()==="map"&&actual==="map")return true;
    if(eg&&eg[1].toLowerCase()==="map"&&actual.startsWith("map<"))return true;
    if(typeof actual==="string"&&typeof expected==="string"&&this.classes.has(actual)&&this.classes.has(expected)){
      let p=this.classes.get(actual).parent;
      const seen=new Set([actual]);
      while(p&&!seen.has(p)){
        if(p===expected)return true;
        seen.add(p);p=this.classes.get(p)?.parent??null;
      }
    }
    return false;
  }
  possibleTypes(type){
    const canonical=this.canonical(this.typeName(type));
    if(canonical==="any"||canonical==="never")return[canonical];
    return splitUnionTypes(canonical).map(member=>this.canonical(member));
  }
  comparableEveryPath(left,right){
    const leftTypes=this.possibleTypes(left),rightTypes=this.possibleTypes(right);
    return leftTypes.every(a=>rightTypes.every(b=>a==="any"||b==="any"||a==="never"||b==="never"||this.compatible(a,b)||this.compatible(b,a)));
  }
  isSubtype(actual,expected){
    actual=this.canonical(this.typeName(actual));
    expected=this.canonical(this.typeName(expected));
    if(actual==="never"||actual===expected||expected==="any")return true;
    if(actual==="any"||expected==="never")return false;
    const actualUnion=splitUnionTypes(actual),expectedUnion=splitUnionTypes(expected);
    // Every possible actual value must be accepted by at least one expected branch.
    if(actualUnion.length>1)return actualUnion.every(member=>this.isSubtype(member,expected));
    if(expectedUnion.length>1)return expectedUnion.some(member=>this.isSubtype(actual,member));
    return this.compatible(actual,expected);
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
    actual=this.typeName(actual);
    if(typeof pattern!=="string"||typeof actual!=="string")return;
    const union=splitUnionTypes(pattern);
    if(union.length>1){
      const matching=union.find(part=>generics.has(part))??union.find(part=>this.compatible(actual,part));
      if(matching)this.unifyGeneric(matching,actual,generics,bindings,node);
      return;
    }
    if(generics.has(pattern)){
      // An empty collection contributes no evidence for T; a later argument may infer it.
      if(actual==="never")return;
      const previous=bindings.get(pattern);
      if(previous&&!this.compatible(actual,previous)&&!this.compatible(previous,actual)){
        this.error(node,"Generic type "+pattern+" has conflicting argument types "+previous+" and "+actual);
      }else if(!previous||previous==="any"||(this.compatible(previous,actual)&&!this.compatible(actual,previous))){
        bindings.set(pattern,actual);
      }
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
    const union=splitUnionTypes(type);
    if(union.length>1)return union.map(part=>this.substituteGenerics(part,bindings)).join(" | ");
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
    let current=this.classes.get(className);
    const seen=new Set();
    while(current&&!seen.has(current.name)){
      seen.add(current.name);
      const method=current.methods.find(item=>item.name===name);
      if(method)return method;
      current=current.parent?this.classes.get(current.parent):null;
    }
    return null;
  }
  validateClassHierarchy(){
    const state=new Map(),reportedCycles=new Set();
    const visit=name=>{
      const status=state.get(name)??0;
      if(status===2)return;
      if(status===1){
        if(!reportedCycles.has(name)){
          reportedCycles.add(name);
          this.error(this.classes.get(name),"Circular class inheritance involving "+name);
        }
        return;
      }
      const node=this.classes.get(name);
      if(!node)return;
      state.set(name,1);
      if(node.parent&&this.classes.has(node.parent))visit(node.parent);
      state.set(name,2);
    };
    for(const name of this.classes.keys())visit(name);

    for(const [className,node] of this.classes){
      const ownNames=new Set();
      for(const method of node.methods){
        if(ownNames.has(method.name))this.error(method,"Duplicate method "+method.name+" in class "+className);
        ownNames.add(method.name);
        let ancestor=node.parent?this.classes.get(node.parent):null,overridden=null,guard=0;
        while(ancestor&&guard++<=this.classes.size){
          overridden=ancestor.methods.find(candidate=>candidate.name===method.name)??null;
          if(overridden)break;
          ancestor=ancestor.parent?this.classes.get(ancestor.parent):null;
        }
        if(!overridden)continue;
        if(Boolean(method.async)!==Boolean(overridden.async)){
          this.error(method,"Override "+className+"."+method.name+" must preserve the async modifier");
        }
        const childGenerics=method.typeParams??[],parentGenerics=overridden.typeParams??[];
        if(childGenerics.length!==parentGenerics.length||childGenerics.some((name,index)=>name!==parentGenerics[index])){
          this.error(method,"Override "+className+"."+method.name+" must preserve generic type parameters");
        }
        const childParams=method.params.slice(1),parentParams=overridden.params.slice(1);
        const childRequired=childParams.filter(parameter=>!parameter.hasDefault).length;
        const parentRequired=parentParams.filter(parameter=>!parameter.hasDefault).length;
        if(childParams.length<parentParams.length||childRequired>parentRequired){
          this.error(method,"Override "+className+"."+method.name+" must accept every argument list accepted by its parent");
        }
        for(let index=0;index<parentParams.length;index++){
          const parentParameter=parentParams[index],childParameter=childParams[index];
          if(!childParameter)continue;
          const parentType=parentParameter.annotation??"any";
          const childType=childParameter.annotation??"any";
          if(!this.isSubtype(parentType,childType)){
            this.error(method,"Override parameter "+childParameter.name+" must accept "+parentType+", but accepts "+childType);
          }
        }
        for(let index=parentParams.length;index<childParams.length;index++){
          if(!childParams[index].hasDefault){
            this.error(method,"Additional override parameter "+childParams[index].name+" must be optional");
          }
        }
        if(method.name!=="init"){
          const parentReturn=overridden.returnType??this.functionReturns.get(overridden)??"any";
          const childReturn=method.returnType??this.functionReturns.get(method)??"any";
          if(!this.isSubtype(childReturn,parentReturn)){
            this.error(method,"Override return type "+childReturn+" is not compatible with parent return type "+parentReturn);
          }
        }
      }
    }
  }
  conditionMayMutate(node){
    if(!node||typeof node!=="object")return false;
    if(node.type==="Call"||node.type==="Await")return true;
    for(const [key,value] of Object.entries(node)){
      if(["line","column","token"].includes(key))continue;
      if(Array.isArray(value)){
        if(value.some(child=>this.conditionMayMutate(child)))return true;
      }else if(value&&typeof value==="object"&&this.conditionMayMutate(value))return true;
    }
    return false;
  }
  contextForCondition(condition,scope,ctx,truthy){
    const narrowings=new Map(ctx.narrowings??[]);
    // A call or await may mutate a captured variable after an earlier null check.
    // Without effect tracking, retaining or recreating those facts is unsound.
    if(this.conditionMayMutate(condition)){
      narrowings.clear();
      return{...ctx,narrowings};
    }
    let test=condition,branch=truthy;
    if(test?.type==="Unary"&&test.op==="not"){
      test=test.value;
      branch=!branch;
    }
    if(test?.type==="Binary"&&["and","or"].includes(test.op)){
      // For A and B, only the true branch guarantees both operands are true.
      // For A or B, only the false branch guarantees both operands are false.
      const canNarrowBoth=(test.op==="and"&&branch)||(test.op==="or"&&!branch);
      if(!canNarrowBoth)return{...ctx,narrowings};
      const afterLeft=this.contextForCondition(test.left,scope,{...ctx,narrowings},branch);
      return this.contextForCondition(test.right,scope,afterLeft,branch);
    }
    if(test?.type!=="Binary"||!["==","!="].includes(test.op))return{...ctx,narrowings};
    let name=null;
    if(test.left?.type==="Variable"&&test.right?.type==="Literal"&&test.right.value===null){
      name=test.left.name;
    }else if(test.right?.type==="Variable"&&test.left?.type==="Literal"&&test.left.value===null){
      name=test.right.name;
    }
    if(!name||!scope.has(name))return{...ctx,narrowings};
    const declared=this.canonical(this.typeName(scope.get(name)));
    if(declared==="any")return{...ctx,narrowings};
    const members=splitUnionTypes(narrowings.get(name)??declared);
    const nonNullBranch=(test.op==="!=")===branch;
    const filtered=members.filter(member=>nonNullBranch?member!=="null":member==="null");
    narrowings.set(name,filtered.length?filtered.join(" | "):"never");
    return{...ctx,narrowings};
  }
  invalidateNarrowings(nodes,ctx){
    const visit=node=>{
      if(!node||typeof node!=="object")return;
      if(node.type==="Function"||node.type==="Class")return;
      if(node.type==="AssignTarget"&&node.target?.type==="Variable"){
        ctx.narrowings?.delete(node.target.name);
      }
      if(node.type==="Call"||node.type==="Await")ctx.narrowings?.clear();
      for(const [key,value] of Object.entries(node)){
        if(["line","column","token"].includes(key))continue;
        if(Array.isArray(value)){for(const child of value)visit(child);}
        else if(value&&typeof value==="object")visit(value);
      }
    };
    for(const node of nodes??[])visit(node);
  }
  statement(n,scope,ctx){
    switch(n.type){
      case "Declare":{
        const actual=this.expression(n.value,scope,ctx);
        if(scope.declared?.has(n.name))this.error(n,"Name "+n.name+" is already declared in this scope");
        else scope.declared?.add(n.name);
        if(n.annotation){
          this.validateTypeAnnotation(n.annotation,ctx.generics,n);
          if(!this.isGeneric(n.annotation,ctx)&&!this.compatible(actual,n.annotation))this.error(n,"Cannot assign "+actual+" to "+n.annotation);
        }
        scope.set(n.name,n.annotation??actual);if(!scope.readonly)scope.readonly=new Set();scope.readonly.delete(n.name);if(n.constant)scope.readonly.add(n.name);ctx.narrowings?.delete(n.name);break;
      }
      case "Speak":this.expression(n.value,scope,ctx);break;
      case "AssignTarget":{
        const value=this.expression(n.value,scope,ctx);
        if(n.target.type==="Variable"){
          const expected=scope.get(n.target.name);
          if(!scope.has(n.target.name))this.error(n,"Unknown identifier "+n.target.name);
          else{
            if(scope.readonly?.has(n.target.name))this.error(n,"Cannot reassign constant "+n.target.name);
            if(expected&&!this.isGeneric(expected,ctx)&&!this.compatible(value,expected))this.error(n,"Cannot assign "+value+" to "+this.typeName(expected));
          }
          ctx.narrowings?.delete(n.target.name);
        }else if(n.target.type==="Index"){
          const objectType=this.expression(n.target.object,scope,ctx);
          const indexType=this.expression(n.target.index,scope,ctx);
          let indexedType="any";
          if(typeof objectType==="string"&&(objectType.startsWith("array<")||objectType.startsWith("list<"))){
            indexedType=objectType.slice(objectType.indexOf("<")+1,-1);
            if(!this.compatible(indexType,"number"))this.error(n,"Array index must be a number, got "+indexType);
          }else if(typeof objectType==="string"&&(objectType.startsWith("map<")||objectType.startsWith("Map<"))){
            const args=splitTypes(objectType.slice(objectType.indexOf("<")+1,-1));
            if(args[0]&&!this.compatible(indexType,args[0]))this.error(n,"Map key type "+indexType+" does not match "+args[0]);
            indexedType=args[1]??"any";
          }else if(objectType==="array"){
            indexedType="any";
            if(!this.compatible(indexType,"number"))this.error(n,"Array index must be a number, got "+indexType);
          }else if(objectType==="map"||objectType==="Map"){
            indexedType="any";
          }else if(objectType!=="any"){
            this.error(n,"Indexed assignment requires an array or map");
          }
          if(!this.compatible(value,indexedType))this.error(n,"Cannot assign "+value+" to indexed value type "+indexedType);
        }else if(n.target.type==="Member"){
          const expected=this.expression(n.target,scope,ctx);
          if(typeof expected==="string"&&expected!=="any"&&!this.compatible(value,expected))this.error(n,"Cannot assign "+value+" to member type "+expected);
        }
        break;
      }
      case "If":
        this.expression(n.test,scope,ctx);
        this.block(n.consequent,this.cloneScope(scope),this.contextForCondition(n.test,scope,ctx,true));
        this.block(n.alternate,this.cloneScope(scope),this.contextForCondition(n.test,scope,ctx,false));
        this.invalidateNarrowings([...n.consequent,...n.alternate],ctx);
        break;
      case "While":
        this.expression(n.test,scope,ctx);
        this.block(n.body,this.cloneScope(scope),{...this.contextForCondition(n.test,scope,ctx,true),loop:ctx.loop+1});
        this.invalidateNarrowings(n.body,ctx);
        break;
      case "For":{
        const typeName=this.canonical(this.typeName(this.expression(n.iterable,scope,ctx))),lower=typeName.toLowerCase();
        let item=lower==="string"?"string":"any";
        if(lower.startsWith("array<")||lower.startsWith("list<"))item=typeName.slice(typeName.indexOf("<")+1,-1);
        else if(lower.startsWith("map<"))item=splitTypes(typeName.slice(typeName.indexOf("<")+1,-1))[0]??"any";
        if(!["string","any"].includes(lower)&&!lower.startsWith("array")&&!lower.startsWith("list")&&!lower.startsWith("map"))this.error(n,"for requires an array, string, or map");
        const s=this.cloneScope(scope);s.declared.add(n.name);s.readonly.delete(n.name);s.set(n.name,item);this.block(n.body,s,{...ctx,loop:ctx.loop+1});this.invalidateNarrowings(n.body,ctx);break;
      }
      case "Function":{
        if(!scope.hoisted?.has(n.name)){
          if(scope.declared?.has(n.name))this.error(n,"Name "+n.name+" is already declared in this scope");
          else scope.declared?.add(n.name);
          scope.set(n.name,{kind:"function",node:n});
        }
        this.functionNode(n,scope);break;
      }
      case "Class":{
        if(n.parent&&!this.classes.has(n.parent))this.error(n,"Unknown parent class "+n.parent);
        if(!scope.hoisted?.has(n.name)){
          if(scope.declared?.has(n.name))this.error(n,"Name "+n.name+" is already declared in this scope");
          else scope.declared?.add(n.name);
          scope.set(n.name,{kind:"class",node:n});
          this.classes.set(n.name,n);
        }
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
        if(n.handler){const s=this.cloneScope(scope);s.declared.add(n.handler.name);s.set(n.handler.name,"any");this.block(n.handler.body,s,ctx);}
        this.block(n.finalizer,this.cloneScope(scope),ctx);this.invalidateNarrowings([...n.body,...(n.handler?.body??[]),...n.finalizer],ctx);break;
      }
      case "TypeAlias":this.validateTypeAnnotation(n.target,new Set(),n);break;
      case "Import":{
        if(!scope.hoisted?.has(n.name)){
          if(scope.declared?.has(n.name))this.error(n,"Name "+n.name+" is already declared in this scope");
          else scope.declared?.add(n.name);
          scope.set(n.name,{kind:"module"});
        }
        break;
      }
      case "ExpressionStatement":this.expression(n.expression,scope,ctx);break;
      default:this.error(n,"Unsupported statement "+n.type);
    }
  }
  block(nodes,scope,ctx){
    const activeContext={...ctx,narrowings:new Map(ctx.narrowings??[])};
    let terminated=false;
    for(const node of nodes){
      if(terminated)this.error(node,"Unreachable code");
      this.statement(node,scope,activeContext);
      if(this.isAbrupt(node))terminated=true;
    }
    return terminated;
  }
  functionNode(n,parent,className=null,parentClass=null){
    const scope=this.cloneScope(parent),generics=new Set(n.typeParams??[]),returns=[];
    if(className){
      scope.readonly.delete("self");scope.set("self",className);
      if(!n.params.length||n.params[0].name!=="self")this.error(n,"Method "+className+"."+n.name+" must declare self as its first parameter");
    }
    if(parentClass){scope.readonly.delete("super");scope.set("super",parentClass);}
    const ctx={returnType:"any",returnTypes:returns,inFunction:true,generics,loop:0,superType:parentClass,narrowings:new Map()};
    if(n.returnType)this.validateTypeAnnotation(n.returnType,generics,n);
    for(const p of n.params){
      if(scope.declared.has(p.name))this.error(n,"Duplicate parameter "+p.name);
      else scope.declared.add(p.name);
      if(p.annotation)this.validateTypeAnnotation(p.annotation,generics,n);
      const defaultType=p.hasDefault?this.expression(p.defaultValue,scope,ctx):null;
      if(p.hasDefault&&p.annotation&&!this.compatible(defaultType,p.annotation))this.error(n,"Default value for "+p.name+" has type "+defaultType+", expected "+p.annotation);
      scope.readonly.delete(p.name);
      scope.set(p.name,p.name==="self"&&className?className:(p.annotation??defaultType??"any"));
    }
    this.block(n.body,scope,ctx);
    const exitsNormally=this.blockExitsFunction(n.body);
    if(n.returnType&&!exitsNormally&&!this.compatible("null",n.returnType))this.error(n,"Function "+n.name+" may complete without returning "+n.returnType);
    const inferredTypes=returns.map(returned=>returned.type);
    if(!exitsNormally)inferredTypes.push("null");
    let inferredReturn=inferredTypes.length?this.commonType(inferredTypes):(exitsNormally?"never":"null");
    for(const returned of returns){
      const actual=returned.type;
      if(n.returnType&&!this.compatible(actual,n.returnType))this.error(returned.node,"Return type "+actual+" does not match "+n.returnType);
    }
    const resolvedReturn=n.returnType??inferredReturn??"null";
    this.functionReturns.set(n,resolvedReturn);
  }
  classFieldType(className,field,inferenceStack=new Set()){
    const fieldKey=className+"."+field;
    if(inferenceStack.has(fieldKey))return"any";
    const nextInferenceStack=new Set(inferenceStack);nextInferenceStack.add(fieldKey);
    const chain=[],visited=new Set();
    let cl=this.classes.get(className);
    while(cl&&!visited.has(cl.name)){
      visited.add(cl.name);
      chain.push(cl);
      cl=cl.parent?this.classes.get(cl.parent):null;
    }
    const findWrite=(node,ownerMethod,ownerClassName)=>{
      if(!node||typeof node!=="object")return undefined;
      if(Array.isArray(node)){
        for(const child of node){
          const found=findWrite(child,ownerMethod,ownerClassName);
          if(found!==undefined)return found;
        }
        return undefined;
      }
      if(node.type==="Class")return undefined;
      if(node.type==="Function")return findWrite(node.body??[],node,ownerClassName);
      if(node.type==="AssignTarget"&&node.target?.type==="Member"&&node.target.object?.type==="Variable"&&node.target.object.name==="self"&&node.target.property===field){
        return this.expressionShallow(node.value,ownerMethod?.params,ownerClassName,nextInferenceStack);
      }
      for(const [key,value] of Object.entries(node)){
        if(["line","column","token"].includes(key))continue;
        const found=findWrite(value,ownerMethod,ownerClassName);
        if(found!==undefined)return found;
      }
      return undefined;
    };
    for(let index=chain.length-1;index>=0;index--){
      for(const method of chain[index].methods){
        const inferred=findWrite(method.body??[],method,chain[index].name);
        if(inferred!==undefined)return inferred;
      }
    }
    return"any";
  }
  expressionShallow(node,params,ownerClassName=null,seen=new Set()){
    if(!node)return"any";
    if(node.type==="Literal")return node.value===null?"null":typeof node.value;
    if(node.type==="Variable"){
      if(node.name==="self"&&ownerClassName)return ownerClassName;
      const param=params?.find(p=>p.name===node.name);
      return param?.annotation??(param?.hasDefault?this.expressionShallow(param.defaultValue,params,ownerClassName,seen):"any");
    }
    if(node.type==="Unary"){
      const inner=this.expressionShallow(node.value,params,ownerClassName,seen);
      return node.op==="not"?"boolean":inner==="number"?"number":"any";
    }
    if(node.type==="Binary"){
      if(["and","or","==","!=","<","<=",">",">="].includes(node.op))return"boolean";
      const left=this.expressionShallow(node.left,params,ownerClassName,seen);
      const right=this.expressionShallow(node.right,params,ownerClassName,seen);
      if(node.op==="+"){
        if(left==="string"||right==="string")return"string";
        if(left==="number"&&right==="number")return"number";
        return"any";
      }
      return left==="number"&&right==="number"?"number":"any";
    }
    if(node.type==="Array"){
      return"array<"+this.commonType(node.elements.map(item=>this.expressionShallow(item,params,ownerClassName,seen)))+">";
    }
    if(node.type==="Map"){
      const keys=node.entries.map(entry=>this.expressionShallow(entry.key,params,ownerClassName,seen));
      const values=node.entries.map(entry=>this.expressionShallow(entry.value,params,ownerClassName,seen));
      return"map<"+this.commonType(keys)+","+this.commonType(values)+">";
    }
    if(node.type==="Await"){
      const awaited=this.expressionShallow(node.value,params,ownerClassName,seen);
      const match=typeof awaited==="string"?awaited.match(/^(?:task|promise)<(.+)>$/):null;
      return match?match[1]:awaited;
    }
    if(node.type==="Index"){
      const object=this.expressionShallow(node.object,params,ownerClassName,seen);
      const generic=typeof object==="string"?object.match(/^(?:array|list|map)<(.+)>$/):null;
      if(generic){
        const args=splitTypes(generic[1]);
        return object.startsWith("map<")?args[1]??"any":args[0]??"any";
      }
      return object==="string"?"string":"any";
    }
    if(node.type==="Member"){
      const object=this.expressionShallow(node.object,params,ownerClassName,seen);
      if(object==="string"&&node.property==="length")return"number";
      if((object==="array"||object==="list"||object.startsWith?.("array<")||object.startsWith?.("list<"))&&node.property==="length")return"number";
      if((object==="map"||object==="Map"||object.startsWith?.("map<"))&&["size","length"].includes(node.property))return"number";
      if(this.classes.has(object))return this.classFieldType(object,node.property,seen);
      return"any";
    }
    if(node.type==="Call"){
      if(node.callee?.type==="Variable"){
        const value=this.global.get(node.callee.name);
        if(value?.kind==="class")return value.node.name;
        if(value?.kind==="function"){
          const fn=value.node,ret=fn.returnType??this.functionReturns.get(fn)??"any";
          return fn.async?"task<"+ret+">":ret;
        }
      }
      if(node.callee?.type==="Member"){
        const receiver=this.expressionShallow(node.callee.object,params,ownerClassName,seen);
        const method=this.findClassMethod(receiver,node.callee.property);
        if(method){
          const ret=method.returnType??this.functionReturns.get(method)??"any";
          return method.async?"task<"+ret+">":ret;
        }
        const builtin=this.builtinMethod(receiver,node.callee.property);
        if(builtin)return builtin.node.returnType??"any";
      }
      return"any";
    }
    return"any";
  }
  expression(n,scope,ctx){
    switch(n.type){
      case "Literal":return n.value===null?"null":typeof n.value;
      case "Variable":{
        if(!scope.has(n.name)){this.error(n,"Unknown identifier "+n.name);return"any";}
        if(ctx.narrowings?.has(n.name))return ctx.narrowings.get(n.name);
        const value=scope.get(n.name);return value?.kind==="function"?value:value??"any";
      }
      case "Super":return ctx.superType??"any";
      case "Await":{
        const awaited=this.expression(n.value,scope,ctx);
        const t=this.canonical(this.typeName(awaited));
        const match=t.match(/^(?:task|promise)<(.+)>$/);
        // Only an actual/dynamic task or an effectful operand can mutate captured bindings.
        if(match||t==="any"||this.conditionMayMutate(n.value))ctx.narrowings?.clear();
        // Runtime await returns non-task values unchanged, so preserve their static type.
        return match?match[1]:t;
      }
      case "Unary":{
        const valueType=this.expression(n.value,scope,ctx);
        if(n.op==="not")return"boolean";
        if(!this.compatible(valueType,"number"))this.error(n,"Unary operator "+n.op+" expects number, got "+valueType);
        return"number";
      }
      case "Binary":{
        const a=this.expression(n.left,scope,ctx);
        if(["and","or"].includes(n.op)){
          const rightContext=this.contextForCondition(n.left,scope,ctx,n.op==="and");
          this.expression(n.right,scope,rightContext);
          return"boolean";
        }
        const b=this.expression(n.right,scope,ctx);
        if(["==","!="].includes(n.op))return"boolean";
        if(["<","<=",">",">="].includes(n.op)){
          if(!this.comparableEveryPath(a,b))this.error(n,"Cannot compare different types across possible union values: "+a+" and "+b);
          return"boolean";
        }
        if(n.op==="+"){
          const results=[];
          for(const left of this.possibleTypes(a))for(const right of this.possibleTypes(b)){
            if(left==="string"||right==="string")results.push("string");
            else if(left==="any"||right==="any")results.push("any");
            else if(left==="number"&&right==="number")results.push("number");
            else this.error(n,"Operator + expects numbers or strings, got "+a+" and "+b);
          }
          return this.commonType(results);
        }
        const numeric=(type)=>this.possibleTypes(type).every(member=>member==="number"||member==="any"||member==="never");
        if(!numeric(a)||!numeric(b))this.error(n,"Operator "+n.op+" expects numbers");
        return"number";
      }
      case "Array":{
        const itemTypes=n.elements.map(e=>this.expression(e,scope,ctx));
        return"array<"+this.commonType(itemTypes)+">";
      }
      case "Map":{
        const keyTypes=[],valueTypes=[];
        for(const e of n.entries){keyTypes.push(this.expression(e.key,scope,ctx));valueTypes.push(this.expression(e.value,scope,ctx));}
        return"map<"+this.commonType(keyTypes)+","+this.commonType(valueTypes)+">";
      }
      case "Index":{
        const o=this.canonical(this.typeName(this.expression(n.object,scope,ctx))),index=this.expression(n.index,scope,ctx);
        const generic=o.match(/^([A-Za-z_][A-Za-z0-9_]*)<(.+)>$/);
        if(generic){
          const base=generic[1].toLowerCase(),args=splitTypes(generic[2]);
          if(base==="array"||base==="list"){
            if(!this.compatible(index,"number"))this.error(n,"Array index must be a number, got "+index);
            return args[0]??"any";
          }
          if(base==="map"){
            if(args[0]&&!this.compatible(index,args[0]))this.error(n,"Map key type "+index+" does not match "+args[0]);
            return args[1]??"any";
          }
        }
        if(o==="array"||o==="list"||o==="string"){
          if(o!=="string"&&!this.compatible(index,"number"))this.error(n,"Array index must be a number, got "+index);
          return o==="string"?"string":"any";
        }
        return"any";
      }
      case "Member":{
        const obj=this.canonical(this.typeName(this.expression(n.object,scope,ctx)));
        if(typeof obj!=="string")return"any";
        if((obj==="array"||obj==="list"||obj.toLowerCase().startsWith("array<")||obj.toLowerCase().startsWith("list<"))&&n.property==="length")return"number";
        if((obj==="string"||obj.startsWith("string<"))&&n.property==="length")return"number";
        if((obj==="map"||obj==="Map"||obj.toLowerCase().startsWith("map<"))&&["size","length"].includes(n.property))return"number";
        const builtin=this.builtinMethod(obj,n.property);
        if(builtin)return builtin;
        if(this.classes.has(obj)){
          let cl=this.classes.get(obj),guard=0;
          while(cl&&guard++<100){const method=cl.methods.find(m=>m.name===n.property);if(method)return{kind:"method",node:method};cl=cl.parent?this.classes.get(cl.parent):null;}
          return this.classFieldType(obj,n.property);
        }
        if(["number","string","boolean","null","array","list","map","Map","function","task","promise"].includes(obj)||obj.startsWith("array<")||obj.startsWith("map<")){
          this.error(n,"Type "+obj+" has no member "+n.property);
        }
        return"any";
      }
      case "Call":{
        const callee=this.expression(n.callee,scope,ctx),args=n.args.map(a=>this.expression(a,scope,ctx));
        ctx.narrowings?.clear();
        if(callee?.kind==="function"){
          const d=callee.node,bindings=this.checkCallArguments(d,args,n,0);
          const ret=this.substituteGenerics(d.returnType??this.functionReturns.get(d)??(this.inferenceMode?"never":"any"),bindings);
          return d.async?"task<"+ret+">":ret;
        }
        if(callee?.kind==="method"||callee?.kind==="builtin"){
          const d=callee.node,bindings=this.checkCallArguments(d,args,n,1);
          const ret=this.substituteGenerics(d.returnType??this.functionReturns.get(d)??(this.inferenceMode?"never":"any"),bindings);
          return d.async?"task<"+ret+">":ret;
        }
        if(callee?.kind==="class"){
          const initializer=this.findClassMethod(callee.node.name,"init");
          if(initializer)this.checkCallArguments(initializer,args,n,1);
          else if(args.length)this.error(n,"Class "+callee.node.name+" takes no arguments");
          return callee.node.name;
        }
        if(typeof callee==="string"&&!["any","function"].includes(callee))this.error(n,"Value of type "+callee+" is not callable");
        return"any";
      }
      default:this.error(n,"Unsupported expression "+n.type);return"any";
    }
  }
}
