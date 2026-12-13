import test from "node:test";
import assert from "node:assert/strict";
import { startWebServer } from "../src/web-server.js";

test("serves the local editor and runs ASTRA source over HTTP",async()=>{
  const app=await startWebServer(0,{openBrowser:false});
  try{
    const page=await fetch(app.url+"/");
    assert.equal(page.status,200);
    assert.match(await page.text(),/ASTRA/);
    const script=await fetch(app.url+"/app.js");
    assert.equal(script.status,200);
    const response=await fetch(app.url+"/api/run",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({source:'speak "web works"\nspeak 2 + 3'})
    });
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.ok,true);
    assert.deepEqual(result.output,["'web works'","5"]);
  }finally{await app.close();}
});

test("rejects browser requests from a different origin",async()=>{
  const app=await startWebServer(0,{openBrowser:false});
  try{
    const response=await fetch(app.url+"/api/run",{
      method:"POST",
      headers:{"Content-Type":"application/json","Origin":"http://example.com"},
      body:JSON.stringify({source:'speak "should not run"'})
    });
    assert.equal(response.status,403);
  }finally{await app.close();}
});
