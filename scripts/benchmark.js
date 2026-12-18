import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine, validateBytecode } from "../src/bytecode.js";
import { optimizeBytecode } from "../src/optimizer.js";

function boundedInteger(name,fallback,min,max){
  const parsed=Number(process.env[name]??fallback);
  if(!Number.isSafeInteger(parsed)||parsed<min||parsed>max){
    throw new Error(name+" must be an integer between "+min+" and "+max+".");
  }
  return parsed;
}

function percentile(values,fraction){
  const sorted=[...values].sort((a,b)=>a-b);
  const index=Math.min(sorted.length-1,Math.max(0,Math.ceil(sorted.length*fraction)-1));
  return sorted[index];
}

function summarize(values){
  const sum=values.reduce((total,value)=>total+value,0);
  return {
    samples:values.length,
    medianMs:Number(percentile(values,0.5).toFixed(3)),
    p95Ms:Number(percentile(values,0.95).toFixed(3)),
    meanMs:Number((sum/values.length).toFixed(3))
  };
}

async function measure(label,run,expected,samples){
  const warmupCount=2;
  for(let i=0;i<warmupCount;i++){
    assert.deepEqual(await run(),expected,label+" warmup result mismatch");
  }
  const durations=[];
  for(let i=0;i<samples;i++){
    const start=performance.now();
    const output=await run();
    const elapsed=performance.now()-start;
    assert.deepEqual(output,expected,label+" result mismatch at sample "+(i+1));
    durations.push(elapsed);
  }
  return summarize(durations);
}

async function main(){
  const samples=boundedInteger("ASTRA_BENCHMARK_SAMPLES",10,3,1000);
  const loopCount=boundedInteger("ASTRA_BENCHMARK_LOOP_COUNT",5000,100,1000000);
  const source=[
    "value total: number := 0",
    "value index: number := 0",
    "while index < "+loopCount+" do",
    "  total += index",
    "  index += 1",
    "end",
    "speak total"
  ].join("\n");
  const ast=new Parser(new Lexer(source).scan()).parse();
  const compilerStart=performance.now();
  const bytecode=new BytecodeCompiler().compile(ast);
  const compileMs=performance.now()-compilerStart;
  const validation=validateBytecode(bytecode);
  assert.equal(validation.ok,true,"compiled bytecode did not pass validation");

  const optimizeStart=performance.now();
  const optimizedBytecode=optimizeBytecode(bytecode);
  const optimizeMs=performance.now()-optimizeStart;
  assert.equal(validateBytecode(optimizedBytecode).ok,true,"optimized bytecode did not pass validation");

  const expected=[loopCount*(loopCount-1)/2];
  const interpreter=async()=>{
    const output=[];
    await new Interpreter(value=>output.push(value)).run(ast);
    return output;
  };
  const vm=async()=>{
    const output=[];
    await new VirtualMachine(value=>output.push(value)).runAsync(bytecode);
    return output;
  };
  const optimizedVm=async()=>{
    const output=[];
    await new VirtualMachine(value=>output.push(value)).runAsync(optimizedBytecode);
    return output;
  };

  const results={
    interpreter:await measure("interpreter",interpreter,expected,samples),
    vm:await measure("vm",vm,expected,samples),
    optimizedVm:await measure("optimized VM",optimizedVm,expected,samples)
  };

  process.stdout.write(JSON.stringify({
    benchmark:"ASTRA interpreter / VM parity and throughput",
    node:process.version,
    platform:process.platform,
    architecture:process.arch,
    loopCount,
    expectedOutput:expected,
    bytecodeInstructions:bytecode.length,
    optimizedBytecodeInstructions:optimizedBytecode.length,
    compileMs:Number(compileMs.toFixed(3)),
    optimizeMs:Number(optimizeMs.toFixed(3)),
    results,
    note:"Measurements are informational and environment-dependent. No universal speedup is implied."
  },null,2)+"\n");
}

main().catch(error=>{
  console.error("ASTRA benchmark failed:",error?.stack??error);
  process.exitCode=1;
});
