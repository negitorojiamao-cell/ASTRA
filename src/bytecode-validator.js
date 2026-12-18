const OPCODES=new Set(["CONST","LOAD","DECLARE","DECLARE_CONST","DECLARE_TYPED","DECLARE_TYPED_CONST","TYPE_ALIAS","STORE","PRINT","POP","DUP","IS_MISSING","TO_BOOL","ENTER_SCOPE","EXIT_SCOPE","UNARY","BINARY","BUILD_ARRAY","BUILD_MAP","SET_INDEX","SET_MEMBER","GET_INDEX","GET_MEMBER","JUMP","JUMP_IF_FALSE","ITER_INIT","ITER_NEXT","ITER_END","ITER_DROP","MAKE_FUNCTION","MAKE_ASYNC_FUNCTION","MAKE_CLASS","CALL","AWAIT","RETURN","TRY_BEGIN","TRY_BEGIN_FINALLY","TRY_END","THROW","IMPORT","HALT"]);
const JUMP_ARGUMENTS={JUMP:[0],JUMP_IF_FALSE:[0],ITER_INIT:[2],ITER_NEXT:[2,3],TRY_BEGIN:[0],TRY_BEGIN_FINALLY:[0]};
const ARGUMENT_COUNTS={CONST:1,LOAD:1,DECLARE:1,DECLARE_CONST:1,DECLARE_TYPED:2,DECLARE_TYPED_CONST:2,TYPE_ALIAS:2,STORE:1,PRINT:0,POP:0,DUP:0,IS_MISSING:0,TO_BOOL:0,ENTER_SCOPE:0,EXIT_SCOPE:0,UNARY:1,BINARY:1,BUILD_ARRAY:1,BUILD_MAP:1,SET_INDEX:0,SET_MEMBER:1,GET_INDEX:0,GET_MEMBER:1,JUMP:1,JUMP_IF_FALSE:1,ITER_INIT:3,ITER_NEXT:4,ITER_END:1,ITER_DROP:1,MAKE_FUNCTION:4,MAKE_ASYNC_FUNCTION:4,MAKE_CLASS:3,CALL:1,AWAIT:0,RETURN:0,TRY_BEGIN:1,TRY_BEGIN_FINALLY:1,TRY_END:0,THROW:0,IMPORT:2,HALT:0};
export function validateBytecode(code){
  if(!Array.isArray(code)||code.length===0)throw new Error("ASTRA bytecode: instructions must be a non-empty array");
  if(code.length>200000)throw new Error("ASTRA bytecode: instruction limit exceeded");
  let haltCount=0;
  for(let index=0;index<code.length;index++){
    const instruction=code[index];
    if(!instruction||typeof instruction!=="object"||Array.isArray(instruction))throw new Error("ASTRA bytecode: invalid instruction at "+index);
    if(typeof instruction.op!=="string"||!OPCODES.has(instruction.op))throw new Error("ASTRA bytecode: unknown opcode at "+index);
    if(instruction.source!==undefined&&(!instruction.source||!Number.isInteger(instruction.source.line)||instruction.source.line<1||!Number.isInteger(instruction.source.column)||instruction.source.column<1))throw new Error("ASTRA bytecode: invalid source location at "+index);
    if(!Array.isArray(instruction.args))throw new Error("ASTRA bytecode: args must be an array at "+index);
    const args=instruction.args;
    if(args.length!==ARGUMENT_COUNTS[instruction.op])throw new Error("ASTRA bytecode: incorrect operand count at "+index);
    if(instruction.op==="CONST"&&!(args[0]===null||typeof args[0]==="string"||typeof args[0]==="boolean"||(typeof args[0]==="number"&&Number.isFinite(args[0]))))throw new Error("ASTRA bytecode: invalid constant value at "+index);
    if(instruction.op==="UNARY"&&!["+","-","not"].includes(args[0]))throw new Error("ASTRA bytecode: invalid unary operator at "+index);
    if(instruction.op==="BINARY"&&!["+","-","*","/","%","^","==","!=","<","<=",">",">=","and","or"].includes(args[0]))throw new Error("ASTRA bytecode: invalid binary operator at "+index);
    if(["ITER_INIT","ITER_NEXT"].includes(instruction.op)&&(!Number.isSafeInteger(args[1])||args[1]<0||args[1]>100000))throw new Error("ASTRA bytecode: invalid iterator id at "+index);
    if(["ITER_END","ITER_DROP"].includes(instruction.op)&&(!Number.isSafeInteger(args[0])||args[0]<0||args[0]>100000))throw new Error("ASTRA bytecode: invalid iterator id at "+index);
    if(instruction.op==="IMPORT"&&(!args[0]||!args[1]))throw new Error("ASTRA bytecode: empty import operand at "+index);
    const jumpArguments=JUMP_ARGUMENTS[instruction.op];
    if(jumpArguments){
      for(const argumentIndex of jumpArguments){
        const target=args[argumentIndex];
        if(!Number.isInteger(target)||target<0||target>=code.length)throw new Error("ASTRA bytecode: invalid jump target at "+index);
      }
    }
    if(["LOAD","DECLARE","DECLARE_CONST","DECLARE_TYPED","DECLARE_TYPED_CONST","TYPE_ALIAS","STORE","GET_MEMBER"].includes(instruction.op)&&typeof args[0]!=="string")throw new Error("ASTRA bytecode: expected a string operand at "+index);
    if(["DECLARE_TYPED","DECLARE_TYPED_CONST","TYPE_ALIAS"].includes(instruction.op)&&typeof args[1]!=="string")throw new Error("ASTRA bytecode: invalid type operand at "+index);
    if(instruction.op==="SET_MEMBER"&&(typeof args[0]!=="string"))throw new Error("ASTRA bytecode: invalid member assignment at "+index);
    if(instruction.op==="IMPORT"&&(typeof args[0]!=="string"||typeof args[1]!=="string"))throw new Error("ASTRA bytecode: invalid import operands at "+index);
    if(instruction.op==="CALL"&&(!Number.isInteger(args[0])||args[0]<0||args[0]>10000))throw new Error("ASTRA bytecode: invalid call argument count at "+index);
    if(instruction.op==="MAKE_CLASS"){
      const [name,parent,methods]=args;
      if(typeof name!=="string"||!name||(parent!==null&&(typeof parent!=="string"||!parent))||!Array.isArray(methods)||methods.length>10000)throw new Error("ASTRA bytecode: invalid class metadata at "+index);
      const names=new Set();
      for(const method of methods){
        if(!method||typeof method.name!=="string"||!method.name||names.has(method.name)||!Number.isInteger(method.entry)||!Number.isInteger(method.end)||method.entry<0||method.entry>=method.end||method.end>=code.length||!Array.isArray(method.params)||method.params.length>10000||(method.async!==undefined&&typeof method.async!=="boolean")||method.params.some(p=>typeof p==="string"?!p:!p||typeof p.name!=="string"||!p.name||typeof p.hasDefault!=="boolean"||(p.annotation!==null&&p.annotation!==undefined&&typeof p.annotation!=="string"))||(method.returnType!==undefined&&method.returnType!==null&&typeof method.returnType!=="string")||(method.typeParams!==undefined&&(!Array.isArray(method.typeParams)||method.typeParams.some(t=>typeof t!=="string")))||new Set(method.params.map(p=>typeof p==="string"?p:p.name)).size!==method.params.length||code[method.end-1]?.op!=="RETURN")throw new Error("ASTRA bytecode: invalid class method metadata at "+index);
        names.add(method.name);
      }
    }
    if(instruction.op==="MAKE_FUNCTION"||instruction.op==="MAKE_ASYNC_FUNCTION"){
      const [name,entry,end,metadata]=args,params=Array.isArray(metadata)?metadata:metadata?.params;
      if(typeof name!=="string"||!name||!Number.isInteger(entry)||!Number.isInteger(end)||entry<0||entry>=end||end>=code.length||!metadata||typeof metadata!=="object"||!Array.isArray(params)||params.length>10000||params.some(p=>typeof p==="string"?!p:!p||typeof p.name!=="string"||!p.name||typeof p.hasDefault!=="boolean"||(p.annotation!==null&&p.annotation!==undefined&&typeof p.annotation!=="string"))||(!Array.isArray(metadata)&&metadata.returnType!==null&&metadata.returnType!==undefined&&typeof metadata.returnType!=="string")||(!Array.isArray(metadata)&&metadata.typeParams!==undefined&&(!Array.isArray(metadata.typeParams)||metadata.typeParams.some(t=>typeof t!=="string")))||new Set(params.map(p=>typeof p==="string"?p:p.name)).size!==params.length)throw new Error("ASTRA bytecode: invalid function metadata at "+index);
      if(code[end-1]?.op!=="RETURN")throw new Error("ASTRA bytecode: function body must end with RETURN at "+index);
    }
    if(["UNARY","BINARY"].includes(instruction.op)&&typeof args[0]!=="string")throw new Error("ASTRA bytecode: invalid operator at "+index);
    if(["BUILD_ARRAY","BUILD_MAP"].includes(instruction.op)&&(!Number.isInteger(args[0])||args[0]<0||args[0]>100000))throw new Error("ASTRA bytecode: invalid collection size at "+index);
    if(["ITER_INIT","ITER_NEXT"].includes(instruction.op)&& (typeof args[0]!=="string"||!Number.isInteger(args[1])||args[1]<0))throw new Error("ASTRA bytecode: invalid iterator operands at "+index);
    if(instruction.op==="HALT")haltCount++;
  }
  if(code[code.length-1].op!=="HALT"||haltCount!==1)throw new Error("ASTRA bytecode: exactly one final HALT instruction is required");
  const tryBegins=new Map(),tryEnds=new Map(),iteratorDefs=new Map(),iteratorNext=new Map(),iteratorCleanup=new Map();
  const functionsForValidation=code.flatMap((instruction,index)=>{
    if(instruction.op==="MAKE_FUNCTION"||instruction.op==="MAKE_ASYNC_FUNCTION")return[{index,entry:instruction.args[1],end:instruction.args[2]}];
    if(instruction.op==="MAKE_CLASS")return instruction.args[2].map(method=>({index,entry:method.entry,end:method.end}));
    return[];
  });
  const codeOwner=index=>functionsForValidation.filter(fn=>fn.entry<=index&&index<fn.end).sort((a,b)=>(a.end-a.entry)-(b.end-b.entry))[0]??null;
  const ownerKey=index=>codeOwner(index)?.index??"main";
  for(let index=0;index<code.length;index++){
    const ins=code[index],args=ins.args,key=ownerKey(index);
    if(ins.op==="TRY_BEGIN"||ins.op==="TRY_BEGIN_FINALLY"){
      tryBegins.set(key,(tryBegins.get(key)??0)+1);
      if(args[0]<=index)throw new Error("ASTRA bytecode: exception handler target must follow TRY_BEGIN at "+index);
      if(ownerKey(args[0])!==key)throw new Error("ASTRA bytecode: exception handler crosses function boundary at "+index);
      if(!code.slice(index+1,args[0]).some(item=>item.op==="TRY_END"))throw new Error("ASTRA bytecode: exception handler has no matching TRY_END before its target at "+index);
    }else if(ins.op==="TRY_END"){
      if(!tryBegins.get(key))throw new Error("ASTRA bytecode: TRY_END without matching TRY_BEGIN at "+index);
      tryEnds.set(key,(tryEnds.get(key)??0)+1);
    }
    if(ins.op==="ITER_INIT"){
      const id=args[1];if(iteratorDefs.has(key+":"+id))throw new Error("ASTRA bytecode: duplicate iterator initialization at "+index);
      iteratorDefs.set(key+":"+id,{index,cleanup:args[2]});
      if(code[args[2]]?.op!=="ITER_END"||code[args[2]]?.args[0]!==id)throw new Error("ASTRA bytecode: iterator initialization must target its matching ITER_END at "+index);
    }else if(ins.op==="ITER_NEXT"){
      const id=args[1],def=iteratorDefs.get(key+":"+id);
      if(!def||iteratorNext.has(key+":"+id))throw new Error("ASTRA bytecode: ITER_NEXT without unique matching ITER_INIT at "+index);
      if(args[2]<def.index||args[2]>=index||args[3]!==def.cleanup)throw new Error("ASTRA bytecode: inconsistent iterator loop targets at "+index);
      iteratorNext.set(key+":"+id,index);
    }else if(ins.op==="ITER_END"||ins.op==="ITER_DROP"){
      const id=args[0];if(!iteratorDefs.has(key+":"+id))throw new Error("ASTRA bytecode: iterator cleanup without matching ITER_INIT at "+index);
      if(ins.op==="ITER_END")iteratorCleanup.set(key+":"+id,(iteratorCleanup.get(key+":"+id)??0)+1);
    }
  }
  for(const [key] of iteratorDefs)if(!iteratorNext.has(key)||iteratorCleanup.get(key)!==1)throw new Error("ASTRA bytecode: incomplete iterator lifecycle for "+key);
  for(const [key,count] of tryBegins)if((tryEnds.get(key)??0)<count)throw new Error("ASTRA bytecode: unterminated exception handler block for "+key);

  const functions=code.flatMap((instruction,index)=>{
    if(instruction.op==="MAKE_FUNCTION"||instruction.op==="MAKE_ASYNC_FUNCTION")return[{index,name:instruction.args[0],entry:instruction.args[1],end:instruction.args[2],params:instruction.args[3]}];
    if(instruction.op==="MAKE_CLASS")return instruction.args[2].map(method=>({index,name:instruction.args[0]+"."+method.name,entry:method.entry,end:method.end,params:method.params}));
    return[];
  });
  for(let i=0;i<functions.length;i++)for(let j=i+1;j<functions.length;j++){
    const a=functions[i],b=functions[j],overlap=a.entry<b.end&&b.entry<a.end;
    const nested=(a.entry<=b.entry&&b.end<=a.end)||(b.entry<=a.entry&&a.end<=b.end);
    if(overlap&&!nested)throw new Error("ASTRA bytecode: overlapping function bodies");
  }
  const owner=pc=>functions.filter(f=>f.entry<=pc&&pc<f.end).sort((a,b)=>(a.end-a.entry)-(b.end-b.entry))[0]??null;
  for(let index=0;index<code.length;index++){
    const instruction=code[index],sourceOwner=owner(index),targets=JUMP_ARGUMENTS[instruction.op]??[];
    if(instruction.op==="RETURN"&&!sourceOwner)throw new Error("ASTRA bytecode: RETURN outside a function at "+index);
    if(instruction.op==="HALT"&&sourceOwner)throw new Error("ASTRA bytecode: HALT inside a function at "+index);
    for(const argumentIndex of targets)if(owner(instruction.args[argumentIndex])!==sourceOwner)throw new Error("ASTRA bytecode: control flow crosses function boundary at "+index);
  }
  const states=new Map(),handlerStates=new Map(),queue=[];
  const sameHandlers=(left,right)=>left.length===right.length&&left.every((entry,index)=>entry.begin===right[index].begin&&entry.stackDepth===right[index].stackDepth);
  const enqueue=(pc,height,sourceOwner,handlerStack=[])=>{
    if(!Number.isInteger(pc)||pc<0||pc>=code.length)throw new Error("ASTRA bytecode: control flow leaves instruction range");
    if(owner(pc)!==sourceOwner)throw new Error("ASTRA bytecode: control flow crosses function boundary at "+pc);
    const key=(sourceOwner?.index??"main")+":"+pc,known=states.get(key);
    if(known!==undefined){
      if(known!==height)throw new Error("ASTRA bytecode: inconsistent stack height at "+pc);
      if(!sameHandlers(handlerStates.get(key)??[],handlerStack))throw new Error("ASTRA bytecode: inconsistent exception handler stack at "+pc);
      return;
    }
    states.set(key,height);handlerStates.set(key,handlerStack);queue.push({pc,height,sourceOwner,handlerStack});
  };
  enqueue(0,0,null);
  for(const fn of functions)enqueue(fn.entry,0,fn);
  let queueIndex=0;
  while(queueIndex<queue.length){
    const {pc,height,sourceOwner,handlerStack}=queue[queueIndex++],instruction=code[pc],a=instruction.args;
    let required=0,delta=0,nextHandlers=handlerStack;
    switch(instruction.op){
      case "CONST":case "LOAD":case "MAKE_FUNCTION":case "MAKE_ASYNC_FUNCTION":case "MAKE_CLASS":delta=1;break;
      case "TYPE_ALIAS":break;
      case "DECLARE":case "DECLARE_CONST":case "DECLARE_TYPED":case "DECLARE_TYPED_CONST":case "STORE":case "PRINT":case "POP":case "JUMP_IF_FALSE":required=1;delta=-1;break;
      case "TO_BOOL":case "UNARY":case "DUP":case "IS_MISSING":required=1;if(instruction.op==="DUP")delta=1;break;
      case "BINARY":required=2;delta=-1;break;
      case "AWAIT":required=1;break;
      case "BUILD_ARRAY":required=a[0];delta=1-a[0];break;
      case "BUILD_MAP":required=a[0]*2;delta=1-a[0]*2;break;
      case "SET_INDEX":required=3;delta=-3;break;
      case "SET_MEMBER":required=2;delta=-2;break;
      case "GET_INDEX":required=2;delta=-1;break;
      case "GET_MEMBER":required=1;delta=0;break;
      case "ITER_INIT":required=1;delta=-1;break;
      case "CALL":required=a[0]+1;delta=-a[0];break;
      case "TRY_BEGIN":case "TRY_BEGIN_FINALLY":
        enqueue(a[0],height+1,sourceOwner,handlerStack);
        nextHandlers=[...handlerStack,{begin:pc,stackDepth:height}];
        break;
      case "TRY_END":
        if(!handlerStack.length)throw new Error("ASTRA bytecode: TRY_END without an active handler at "+pc);
        nextHandlers=handlerStack.slice(0,-1);
        break;
      case "THROW":required=1;delta=-1;break;
      case "RETURN":required=1;delta=-1;break;
      case "HALT":break;
    }
    if(height<required)throw new Error("ASTRA bytecode: stack underflow at "+pc);
    const nextHeight=height+delta;
    if(instruction.op==="THROW")continue;
    if(instruction.op==="RETURN"){
      if(!sourceOwner)throw new Error("ASTRA bytecode: RETURN outside a function at "+pc);
      if(handlerStack.length)throw new Error("ASTRA bytecode: RETURN with active exception handlers at "+pc);
      // RETURN consumes its top value and the VM drops the remainder of the
      // current frame's operand stack when restoring the caller frame.
      continue;
    }
    if(instruction.op==="HALT"){
      if(sourceOwner)throw new Error("ASTRA bytecode: HALT inside a function at "+pc);
      if(handlerStack.length)throw new Error("ASTRA bytecode: HALT with active exception handlers");
      if(nextHeight!==0)throw new Error("ASTRA bytecode: non-empty stack at HALT");
      continue;
    }
    if(instruction.op==="JUMP"){enqueue(a[0],nextHeight,sourceOwner,nextHandlers);continue;}
    if(instruction.op==="JUMP_IF_FALSE"){enqueue(a[0],nextHeight,sourceOwner,nextHandlers);enqueue(pc+1,nextHeight,sourceOwner,nextHandlers);continue;}
    if(instruction.op==="ITER_INIT"){enqueue(a[2],nextHeight,sourceOwner,nextHandlers);enqueue(pc+1,nextHeight,sourceOwner,nextHandlers);continue;}
    if(instruction.op==="ITER_NEXT"){enqueue(a[2],nextHeight,sourceOwner,nextHandlers);enqueue(a[3],nextHeight,sourceOwner,nextHandlers);continue;}
    if(instruction.op==="TRY_BEGIN"||instruction.op==="TRY_BEGIN_FINALLY"){enqueue(pc+1,nextHeight,sourceOwner,nextHandlers);continue;}
    enqueue(pc+1,nextHeight,sourceOwner,nextHandlers);
  }
  return{ok:true,instructions:code.length,functions:functions.length};
}
