import { validateBytecode } from "./bytecode-validator.js";

const JUMP_TARGETS={
  JUMP:[0],JUMP_IF_FALSE:[0],ITER_INIT:[2],ITER_NEXT:[2,3],TRY_BEGIN:[0],TRY_BEGIN_FINALLY:[0]
};

function constant(value){
  return value===null||typeof value==="string"||typeof value==="boolean"||
    (typeof value==="number"&&Number.isFinite(value));
}

function fold(op,left,right){
  if(op==="==")return left===right;
  if(op==="!=")return left!==right;
  if(op==="+"){
    if(typeof left==="string"||typeof right==="string")return String(left)+String(right);
    if(typeof left!=="number"||typeof right!=="number")return null;
    const value=left+right;return Number.isFinite(value)?value:null;
  }
  if(["<","<=",">",">="].includes(op)){
    if(typeof left!==typeof right||!(typeof left==="number"||typeof left==="string"))return null;
    return {"<":left<right,"<=":left<=right,">":left>right,">=":left>=right}[op];
  }
  if(typeof left!=="number"||typeof right!=="number"||!Number.isFinite(left)||!Number.isFinite(right))return null;
  if((op==="/"||op==="%")&&right===0)return null;
  let value;
  switch(op){
    case "-":value=left-right;break;
    case "*":value=left*right;break;
    case "/":value=left/right;break;
    case "%":value=left%right;break;
    case "^":value=left**right;break;
    default:return null;
  }
  return Number.isFinite(value)?value:null;
}

export function optimizeBytecode(input){
  validateBytecode(input);
  const code=input.map(instruction=>({...instruction,args:[...instruction.args]}));
  const targets=new Set();
  for(const instruction of code){
    for(const index of JUMP_TARGETS[instruction.op]??[])targets.add(instruction.args[index]);
    if(instruction.op==="MAKE_FUNCTION"||instruction.op==="MAKE_ASYNC_FUNCTION"){
      targets.add(instruction.args[1]);
      targets.add(instruction.args[2]);
    }
    if(instruction.op==="MAKE_CLASS")for(const method of instruction.args[2]){
      targets.add(method.entry);
      targets.add(method.end);
    }
  }
  let folded=0;
  for(let index=0;index+3<code.length;index++){
    const first=code[index],second=code[index+1],operation=code[index+2];
    if(first.op!=="CONST"||second.op!=="CONST"||operation.op!=="BINARY")continue;
    if(targets.has(index+1)||targets.has(index+2))continue;
    const [left]=first.args,[right]=second.args,[operator]=operation.args;
    if(!constant(left)||!constant(right))continue;
    const value=fold(operator,left,right);
    if(value===null&&!(operator==="=="||operator==="!="||operator==="<"||operator==="<="||operator===">"||operator===">="))continue;
    if(!constant(value))continue;
    code[index]={op:"CONST",args:[value],...(operation.source?{source:operation.source}:{})};
    code[index+1]={op:"JUMP",args:[index+3],...(second.source?{source:second.source}:{})};
    folded++;index+=2;
  }
  validateBytecode(code);
  Object.defineProperty(code,"optimizationStats",{value:{foldedConstants:folded},enumerable:false});
  return code;
}
