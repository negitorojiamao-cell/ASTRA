const BUILTINS=new Set(["number","string","boolean","null","array","map","Map","function","any","task"]);
export class TypeChecker {
  constructor(){this.errors=[];this.global=new Map();this.aliases=new Map();this.classes=new Map();}
  check(program){
    this.errors=[];this.global=new Map();this.aliases=new Map();this.classes=new Map();
    for(const node of program.body){
      if(node.type==="Function")this.global.set(node.name,{kind:"function",node});
      if(node.type==="Class"){this.classes.set(node.name,node);this.global.set(node.name,{kind:"class",node});}
      if(node.type==="TypeAlias")this.aliases.set(node.name,node.target);
      if(node.type==="Import")this.global.set(node.name,{kind:"module"});
    }
    const scope=new Map(this.global);
    for(const node of program.body)this.statement(node,scope,{returnType:null,generics:new Set(),loop:0});
    if(this.errors.length){const err=new Error("ASTRA type check failed:\n"+this.errors.map(e=>"  "+e).join("\n"));err.diagnostics=this.errors;throw err;}
    return{ok:true,checked:program.body.length,errors:[]};
  }
  error(node,message){const line=node?.line??node?.token?.line;this.errors.push((line?"line "+line+": ":"")+message);}
  canonical(type){let value=type;if(!value)return"any";let previous;while(this.aliases.has(value)&&value!==previous){previous=value;value=this.aliases.get(value);}return value;}
  compatible(actual,expected){
    actual=this.canonical(actual);expected=this.canonical(expected);
    if(!actual||!expected||actual==="any"||expected==="any"||actual===expected)return true;
    const generic=expected.match(/^(array|list)<(.+)>$/);
    if(generic)return actual.startsWith("array");
    const map=expected.match(/^map<(.+),(.+)>$/);if(map)return actual.startsWith("map");
    if(this.classes.has(actual)&&this.classes.has(expected)){let p=this.classes.get(actual).parent;while(p){if(p===expected)return true;p=this.classes.get(p)?.parent??null;}}
    return false;
  }
  statement(n,scope,ctx){
    switch(n.type){
      case "Declare":{const actual=this.expression(n.value,scope,ctx);if(n.annotation&&!this.compatible(actual,n.annotation))this.error(n,"Cannot assign "+actual+" to "+n.annotation);scope.set(n.name,n.annotation??actual);break;}
      case "Speak":this.expression(n.value,scope,ctx);break;
      case "AssignTarget":{const target=this.expression(n.target,scope,ctx);const value=this.expression(n.value,scope,ctx);if(n.target.type==="Variable"){const expected=scope.get(n.target.name);if(expected&&!this.compatible(value,expected))this.error(n,"Cannot assign "+value+" to "+expected);}else if(n.target.type==="Index"&&target==="array"&&value==="null"){}break;}
      case "If":this.expression(n.test,scope,ctx);this.block(n.consequent,new Map(scope),ctx);this.block(n.alternate,new Map(scope),ctx);break;
      case "While":this.expression(n.test,scope,ctx);this.block(n.body,new Map(scope),{...ctx,loop:ctx.loop+1});break;
      case "For":{const t=this.expression(n.iterable,scope,ctx);const item=t==="string"?"string":t.startsWith("array<")?t.slice(6,-1):"any";const s=new Map(scope);s.set(n.name,item);this.block(n.body,s,{...ctx,loop:ctx.loop+1});break;}
      case "Function":this.functionNode(n,scope);break;
      case "Class":{const s=new Map(scope);s.set("self",n.name);if(n.parent)s.set("super",n.parent);for(const method of n.methods)this.functionNode(method,new Map(scope),n.name);break;}
      case "Return":if(!ctx.inFunction)this.error(n,"return outside a function");else{const t=this.expression(n.value,scope,ctx);if(!this.compatible(t,ctx.returnType))this.error(n,"Return type "+t+" does not match "+ctx.returnType);}break;
      case "Throw":this.expression(n.value,scope,ctx);break;
      case "Break":case "Continue":if(!ctx.loop)this.error(n,n.type.toLowerCase()+" outside a loop");break;
      case "Try":this.block(n.body,new Map(scope),ctx);if(n.handler){const s=new Map(scope);s.set(n.handler.name,"string");this.block(n.handler.body,s,ctx);}this.block(n.finalizer,new Map(scope),ctx);break;
      case "TypeAlias":if(!BUILTINS.has(n.target)&&!this.classes.has(n.target)&&!this.aliases.has(n.target))this.error(n,"Unknown type "+n.target);break;
      case "Import":break;
      case "ExpressionStatement":this.expression(n.expression,scope,ctx);break;
      default:this.error(n,"Unsupported statement "+n.type);
    }
  }
  block(nodes,scope,ctx){for(const n of nodes)this.statement(n,scope,ctx);}
  functionNode(n,parent,className=null){
    const scope=new Map(parent),generics=new Set(n.typeParams??[]);
    if(className)scope.set("self",className);
    for(const p of n.params)scope.set(p.name,p.annotation??"any");
    this.block(n.body,scope,{returnType:n.returnType??"any",generics,loop:0,inFunction:true});
  }
  expression(n,scope,ctx){
    switch(n.type){
      case "Literal":return n.value===null?"null":typeof n.value;
      case "Variable":if(!scope.has(n.name)){this.error(n,"Unknown identifier "+n.name);return"any";}return scope.get(n.name)??"any";
      case "Super":return"any";
      case "Await":{const t=this.expression(n.value,scope,ctx);return t.startsWith("task<")?t.slice(5,-1):"any";}
      case "Unary":return this.expression(n.value,scope,ctx);
      case "Binary":{const a=this.expression(n.left,scope,ctx),b=this.expression(n.right,scope,ctx);if(["==","!=","<","<=",">",">=","and","or"].includes(n.op))return"boolean";if(n.op==="+"&&(a==="string"||b==="string"))return"string";if(!this.compatible(a,"number")||!this.compatible(b,"number"))this.error(n,"Operator "+n.op+" expects numbers");return"number";}
      case "Array":{let item="any";for(const e of n.elements){const t=this.expression(e,scope,ctx);if(item==="any")item=t;else if(!this.compatible(t,item))item="any";}return"array<"+item+">";}
      case "Map":{let kt="any",vt="any";for(const e of n.entries){const k=this.expression(e.key,scope,ctx),v=this.expression(e.value,scope,ctx);if(kt==="any")kt=k;if(vt==="any")vt=v;}return"map<"+kt+","+vt+">";}
      case "Index":{const o=this.expression(n.object,scope,ctx);this.expression(n.index,scope,ctx);if(o.startsWith("array<"))return o.slice(6,-1);if(o.startsWith("map<"))return o.slice(o.indexOf(",")+1).replace(/>$/,"");if(o==="string")return"string";return"any";}
      case "Member":{const o=this.expression(n.object,scope,ctx);if(o.startsWith("array<")&&n.property==="length")return"number";if(o==="string"&&n.property==="length")return"number";if(this.classes.has(o)){const cl=this.classes.get(o);const method=cl.methods.find(m=>m.name===n.property);return method?{kind:"method",node:method}:"any";}return"any";}
      case "Call":{const callee=this.expression(n.callee,scope,ctx);const args=n.args.map(a=>this.expression(a,scope,ctx));if(callee?.kind==="function"){const d=callee.node;if(args.length!==d.params.length)this.error(n,"Function "+d.name+" expects "+d.params.length+" arguments");d.params.forEach((p,i)=>{if(p.annotation&&!this.compatible(args[i],p.annotation)&&!d.typeParams?.includes(p.annotation))this.error(n,"Argument "+p.name+" expects "+p.annotation);});let ret=d.returnType??"any";if(d.typeParams?.length&&ret===d.typeParams[0]){const index=d.params.findIndex(p=>p.annotation===ret);if(index>=0)ret=args[index]??"any";}return d.async?"task<"+ret+">":ret;}if(callee?.kind==="method")return callee.node.returnType??"any";return"any";}
      default:this.error(n,"Unsupported expression "+n.type);return"any";
    }
  }
}
