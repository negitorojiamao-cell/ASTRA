import test from "node:test";
import assert from "node:assert/strict";
import { DebugSession } from "../src/debugger-session.js";
import { DebugAdapter } from "../src/debugger-adapter.js";

test("CLI-facing ADP adapter validates requests and exposes debugger operations",async()=>{
  const sourceFile="C:/astra/main.astra";
  const session=new DebugSession({sourceFile,initialMode:"continue"});
  const adapter=new DebugAdapter(session,{sourceFile,evaluate:async expression=>({valuePreview:expression==="answer + 1"?"43":"42"})});
  const send=(id,command,args={})=>adapter.request({type:"request",id,command,arguments:args});
  const initialized=await send(1,"initialize");
  assert.equal(initialized.success,true);
  assert.equal(initialized.result.protocolVersion,1);
  assert.equal(initialized.result.capabilities.vm,true);
  const configured=await send(2,"setBreakpoints",{filePath:sourceFile,breakpoints:[{id:"bp-main",line:4,condition:"ready"}]});
  assert.equal(configured.success,true);
  assert.equal(configured.result.breakpoints[0].condition,"ready");
  const disabled=await send(3,"setBreakpointEnabled",{id:"bp-main",enabled:false});
  assert.equal(disabled.success,true);
  assert.equal(disabled.result.breakpoints[0].enabled,false);
  const evaluated=await send(4,"evaluate",{expression:"answer + 1"});
  assert.deepEqual(evaluated.result,{valuePreview:"43"});
  const missing=await send(5,"removeBreakpoint",{id:"missing"});
  assert.equal(missing.success,false);
  assert.equal(missing.error.code,"UNKNOWN_BREAKPOINT");
  const resumed=await send(6,"stepOver");
  assert.equal(resumed.success,true);
  assert.equal(resumed.result.state.status,"running");
});
