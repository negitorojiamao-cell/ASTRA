import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { TypeChecker } from "../src/typechecker.js";
import { BytecodeCompiler, VirtualMachine, validateBytecode } from "../src/bytecode.js";
import { PackageManager } from "../src/package-manager.js";
import { formatSource } from "../src/formatter.js";

function parse(source){return new Parser(new Lexer(source).scan()).parse();}
async function execute(source,options={}){
  const output=[];
  await new Interpreter(v=>output.push(v),options).run(parse(source));
  return output;
}

test("prints strings and variables",async()=>assert.deepEqual(await execute('value name := "ASTRA"\nspeak name'),["ASTRA"]));
test("evaluates arithmetic precedence",async()=>assert.deepEqual(await execute("speak 2 + 3 * 4"),[14]));
test("short-circuits boolean operators",async()=>assert.deepEqual(await execute('speak false and missing\nspeak true or missing'),[false,true]));
test("runs if/else",async()=>assert.deepEqual(await execute('value n := 5\nif n > 3 then\nspeak "yes"\nelse\nspeak "no"\nend'),["yes"]));
test("runs while and compound assignment",async()=>assert.deepEqual(await execute("value n := 1\nwhile n <= 3 do\nspeak n\nn += 1\nend"),[1,2,3]));
test("rejects undeclared variables",async()=>await assert.rejects(execute("speak missing"),/Unknown name/));
test("defines and calls functions with return values",async()=>assert.deepEqual(await execute("fn add(a, b)\nreturn a + b\nend\nspeak add(7, 8)"),[15]));
test("supports recursive functions",async()=>assert.deepEqual(await execute("fn fact(n)\nif n <= 1 then\nreturn 1\nend\nreturn n * fact(n - 1)\nend\nspeak fact(5)"),[120]));
test("supports arrays, indexing and mutation",async()=>assert.deepEqual(await execute("value xs := [10, 20, 30]\nxs[1] = 99\nspeak xs[1]\nspeak xs.length"),[99,3]));
test("enforces declared types",async()=>await assert.rejects(execute('value age: number := "young"'),/Type error/));
test("supports type aliases",async()=>assert.deepEqual(await execute("type Score = number\nvalue points: Score := 42\nspeak points"),[42]));
test("imports exported module members",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-test-"));
  try{mkdirSync(join(dir,"lib"));writeFileSync(join(dir,"lib","math.astra"),"export value base := 40\nexport fn twice(n)\nreturn n * 2\nend\n");
    assert.deepEqual(await execute('import "lib/math.astra" as math\nspeak math.base\nspeak math.twice(21)',{baseDir:dir}),[40,42]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("rejects wrong function argument count",async()=>await assert.rejects(execute("fn one(x)\nreturn x\nend\nspeak one()"),/expects 1 argument/));
test("creates classes, initializes fields and calls methods",async()=>assert.deepEqual(await execute(
  "class Counter\nfn init(self, start: number)\nself.value = start\nend\nfn add(self, amount: number): number\nself.value += amount\nreturn self.value\nend\nend\nvalue count: Counter := Counter(10)\nspeak count.add(5)\nspeak count.value"
),[15,15]));
test("checks class types",async()=>await assert.rejects(execute(
  'class User\nfn init(self)\nself.name = "A"\nend\nend\nvalue n: number := User()'
),/Type error/));
test("supports single inheritance and super",async()=>assert.deepEqual(await execute(
  'class Animal\nfn speak(self): string\nreturn "animal"\nend\nend\nclass Dog extends Animal\nfn speak(self): string\nreturn super.speak() + " dog"\nend\nend\nvalue pet := Dog()\nspeak pet.speak()'
),["animal dog"]));
test("supports for loops over arrays and strings",async()=>assert.deepEqual(await execute(
  'for item in [2, 4, 6] do\nspeak item\nend\nfor letter in "ab" do\nspeak letter\nend'
),[2,4,6,"a","b"]));
test("supports break and continue",async()=>assert.deepEqual(await execute(
  "value n := 0\nwhile n < 6 do\nn += 1\nif n == 2 then\ncontinue\nend\nif n == 5 then\nbreak\nend\nspeak n\nend"
),[1,3,4]));
test("rejects break outside loops",async()=>await assert.rejects(execute("break"),/outside a loop/));
test("catches thrown values and executes finally",async()=>assert.deepEqual(await execute(
  'try\nthrow "problem"\ncatch error\nspeak error\nfinally\nspeak "cleanup"\nend'
),["problem","cleanup"]));
test("catches interpreter runtime errors",async()=>assert.deepEqual(await execute(
  'try\nspeak 1 / 0\ncatch problem\nspeak problem\nend'
),["Division by zero"]));
test("executes finally before returning",async()=>assert.deepEqual(await execute(
  'fn getValue()\ntry\nreturn 7\nfinally\nspeak "finally"\nend\nend\nspeak getValue()'
),["finally",7]));
test("rejects return outside a function",async()=>await assert.rejects(execute("return 1"),/outside a function/));
test("supports array and string methods",async()=>assert.deepEqual(await execute(
  'value word := " Astra "\nspeak word.trim().upper()\nvalue list := [1, 2]\nlist.push(3)\nspeak list.length\nspeak list.join("-")'
),["ASTRA",3,"1-2-3"]));
test("supports maps and map helpers",async()=>assert.deepEqual(await execute(
  'value user := {"name": "Ada", "age": 17}\nspeak user["name"]\nspeak user.size\nuser["age"] = 18\nspeak user.get("age")\nspeak user.has("name")'
),["Ada",2,18,true]));
test("enforces generic collection types",async()=>await assert.rejects(execute(
  'value nums: array<number> := [1, 2, "bad"]'
),/Type error/));
test("supports generic functions and inferred return types",async()=>assert.deepEqual(await execute(
  'fn identity<T>(item: T): T\nreturn item\nend\nspeak identity(42)\nspeak identity("ok")'
),[42,"ok"]));
test("supports built-in standard modules",async()=>assert.deepEqual(await execute(
  'import "std/math" as math\nimport "std/text" as text\nimport "std/sequence" as seq\nspeak math.sqrt(81)\nspeak text.upper("astra")\nfor n in seq.range(1, 4) do\nspeak n\nend'
),[9,"ASTRA",1,2,3]));
test("global random returns a number in the half-open unit interval",async()=>{
  const source="speak random()";
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  await new Interpreter(v=>interpreterOutput.push(v)).run(ast);
  new VirtualMachine(v=>vmOutput.push(v)).run(new BytecodeCompiler().compile(ast));
  for(const value of [...interpreterOutput,...vmOutput])assert.equal(typeof value,"number");
  for(const value of [...interpreterOutput,...vmOutput])assert.ok(value>=0&&value<1);
});
test("type checker accepts the global random function",()=>{
  const result=new TypeChecker().check(parse("value sample: number := random()"));
  assert.equal(result.ok,true);
});
test("global random cannot be redeclared",()=>assert.throws(
  ()=>new TypeChecker().check(parse("value random := 1")),
  /Duplicate declaration random/
));
test("supports async functions and await",async()=>assert.deepEqual(await execute(
  'async fn getValue(): number\nreturn 42\nend\nspeak await getValue()'
),[42]));
test("supports async standard sleep",async()=>{
  const before=Date.now();assert.deepEqual(await execute('import "std/async" as async\nawait async.sleep(5)\nspeak "done"'),["done"]);assert.ok(Date.now()-before>=3);
});
test("supports concurrent async task creation",async()=>assert.deepEqual(await execute(
  'async fn later(n: number): number\nreturn n * 2\nend\nvalue taskA := later(2)\nvalue taskB := later(3)\nspeak await taskA\nspeak await taskB'
),[4,6]));
test("function break does not break its caller loop",async()=>await assert.rejects(execute(
  "fn invalid()\nbreak\nend\nwhile true do\ninvalid()\nend"
),/cannot cross a function boundary/));
test("type checker accepts valid typed code",()=>{
  const ast=parse("fn add(a: number, b: number): number\nreturn a + b\nend\nvalue result: number := add(1, 2)");
  assert.equal(new TypeChecker().check(ast).ok,true);
});
test("type checker rejects mismatched assignments",()=>assert.throws(()=>new TypeChecker().check(parse('value n: number := "wrong"')),/type check failed/i));
test("type checker reports unknown identifiers",()=>assert.throws(()=>new TypeChecker().check(parse("speak missing")),/Unknown identifier/));
test("bytecode VM runs arithmetic, branches and loops",()=>{
  const ast=parse('value n := 0\nwhile n < 3 do\nn += 1\nend\nspeak n\nif n == 3 then\nspeak "ok"\nelse\nspeak "bad"\nend');
  const output=[],code=new BytecodeCompiler().compile(ast),result=new VirtualMachine(v=>output.push(v)).run(code);
  assert.deepEqual(output,[3,"ok"]);assert.ok(result.steps>0);
});
test("bytecode VM runs for loop with continue",()=>{
  const ast=parse("value total := 0\nfor n in [1, 2, 3] do\nif n == 2 then\ncontinue\nend\ntotal += n\nend\nspeak total");
  const output=[];new VirtualMachine(v=>output.push(v)).run(new BytecodeCompiler().compile(ast));assert.deepEqual(output,[4]);
});
test("bytecode VM supports indexed array assignment",()=>{
  const ast=parse("value a := [1, 2]\na[0] = 9\nspeak a[0]");
  const output=[];new VirtualMachine(v=>output.push(v)).run(new BytecodeCompiler().compile(ast));assert.deepEqual(output,[9]);
});
test("package manager initializes manifests and lockfiles",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-"));
  try{const pm=new PackageManager(dir);const manifest=await pm.init("test-app");assert.equal(manifest.name,"test-app");const lock=await pm.install();assert.equal(lock.lockVersion,2);assert.ok(readFileSync(join(dir,"astra.json"),"utf8").includes("test-app"));}finally{rmSync(dir,{recursive:true,force:true});}
});
test("package manager installs local packages and removes them",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-"));
  try{
    const project=join(dir,"project"),pkg=join(dir,"library");mkdirSync(project);mkdirSync(pkg);
    writeFileSync(join(pkg,"astra-package.json"),JSON.stringify({name:"mylib",version:"1.2.0",entry:"main.astra"}));
    writeFileSync(join(pkg,"main.astra"),'export value answer := 42\n');
    const pm=new PackageManager(project);await pm.init("test-app");const dep=await pm.add("mylib",pkg);assert.equal(dep.version,"1.2.0");
    const lock=await pm.install();assert.equal(lock.packages.mylib.version,"1.2.0");await pm.remove("mylib");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("bytecode VM supports nested for loops with independent iterators",()=>{
  const ast=parse("value total := 0\nfor outer in [1, 2] do\nfor inner in [3, 4] do\ntotal += outer * inner\nend\nend\nspeak total");
  const output=[];new VirtualMachine(v=>output.push(v)).run(new BytecodeCompiler().compile(ast));assert.deepEqual(output,[21]);
});
test("bytecode VM short circuits both boolean operators",()=>{
  const ast=parse('speak false and missing\nspeak true or missing');
  const output=[];new VirtualMachine(v=>output.push(v)).run(new BytecodeCompiler().compile(ast));assert.deepEqual(output,[false,true]);
});
test("supports local package imports end to end",async()=>{
  const root=mkdtempSync(join(tmpdir(),"astra-pkg-integration-"));
  try{
    const project=join(root,"project"),library=join(root,"source-library");
    mkdirSync(project);mkdirSync(library);
    writeFileSync(join(library,"astra-package.json"),JSON.stringify({name:"mylib",version:"1.0.0",entry:"main.astra"}));
    writeFileSync(join(library,"main.astra"),'export value answer := 42\nexport fn double(n: number): number\nreturn n * 2\nend\n');
    const pm=new PackageManager(project);await pm.init("sample-app");await pm.add("mylib",library);
    const manifest=await pm.readManifest();
    assert.deepEqual(await execute('import "mylib" as lib\nspeak lib.answer\nspeak lib.double(21)',{
      baseDir:project,projectDir:project,dependencies:manifest.dependencies
    }),[42,42]);
  }finally{rmSync(root,{recursive:true,force:true});}
});
test("rejects package manifest path traversal",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-security-"));
  try{
    const pm=new PackageManager(dir);
    writeFileSync(join(dir,"astra.json"),JSON.stringify({name:"demo",version:"1.0.0",entry:"main.astra",dependencies:{evil:{version:"1.0.0",path:"../outside",entry:"main.astra"}}}));
    await assert.rejects(pm.readManifest(),/unsafe path segment/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("supports generic aliases for nested collections",async()=>assert.deepEqual(await execute(
  'type NumberMap = map<string, number>\nvalue scores: NumberMap := {"Ada": 10}\nspeak scores["Ada"]'
),[10]));
test("validates class generic collections and inherited type",async()=>assert.deepEqual(await execute(
  'class Base\nfn init(self)\nself.label = "base"\nend\nend\nclass Child extends Base\nend\nvalue item: Base := Child()\nspeak item.label'
),["base"]));

test("validates compiled bytecode and rejects invalid jumps",()=>{
  const code=new BytecodeCompiler().compile(parse("speak 42"));
  assert.equal(validateBytecode(code).ok,true);
  assert.throws(()=>validateBytecode([{op:"JUMP",args:[99]},{op:"HALT",args:[]}]),/jump target/);
  assert.throws(()=>validateBytecode([{op:"UNKNOWN",args:[]},{op:"HALT",args:[]}]),/unknown opcode/);
  assert.throws(()=>validateBytecode([{op:"CONST",args:[]},{op:"HALT",args:[]}]),/operand count/);
});
test("runs a saved bytecode file through the CLI",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-file-"));
  try{
    const file=join(dir,"program.ab.json");
    const instructions=new BytecodeCompiler().compile(parse('value n := 6 * 7\nspeak n'));
    writeFileSync(file,JSON.stringify({format:"ASTRA-BYTECODE",version:1,source:"test.astra",instructions}));
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm-file",file],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/42/);
    assert.match(result.stdout,/VM finished/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("rejects a malformed saved bytecode file through the CLI",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-invalid-"));
  try{
    const file=join(dir,"bad.ab.json");
    writeFileSync(file,JSON.stringify({format:"ASTRA-BYTECODE",version:1,instructions:[{op:"JUMP",args:[999]},{op:"HALT",args:[]}]}));
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm-file",file],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/jump target/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("restores while and for block scopes across continue and break",()=>{
  const ast=parse("value total := 0\nfor n in [1, 2, 3, 4] do\nif n == 2 then\ncontinue\nend\nif n == 4 then\nbreak\nend\nvalue local := n\ntotal += local\nend\nspeak total");
  const output=[];new VirtualMachine(v=>output.push(v)).run(new BytecodeCompiler().compile(ast));assert.deepEqual(output,[4]);
});

test("validates bytecode instructions and jump targets",()=>{
  const code=new BytecodeCompiler().compile(parse("speak 42"));
  assert.equal(validateBytecode(code).ok,true);
  assert.throws(()=>validateBytecode([{op:"JUMP",args:[99]},{op:"HALT",args:[]}]),/jump target/);
  assert.throws(()=>validateBytecode([{op:"UNKNOWN",args:[]},{op:"HALT",args:[]}]),/unknown opcode/);
  assert.throws(()=>validateBytecode([{op:"CONST",args:[]},{op:"HALT",args:[]}]),/operand count/);
});
test("runs a saved bytecode file through the CLI",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-file-"));
  try{
    const file=join(dir,"program.ab.json");
    const instructions=new BytecodeCompiler().compile(parse('value n := 6 * 7\nspeak n'));
    writeFileSync(file,JSON.stringify({format:"ASTRA-BYTECODE",version:1,source:"test.astra",instructions}));
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm-file",file],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/42/);
    assert.match(result.stdout,/VM finished/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("rejects malformed saved bytecode files",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-invalid-"));
  try{
    const file=join(dir,"bad.ab.json");
    writeFileSync(file,JSON.stringify({format:"ASTRA-BYTECODE",version:1,instructions:[{op:"JUMP",args:[999]},{op:"HALT",args:[]}]}));
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm-file",file],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/jump target/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("executes VM and async example programs",async()=>{
  const vmSource=readFileSync(new URL("../examples/vm.astra",import.meta.url),"utf8");
  const vmOutput=[],vmCode=new BytecodeCompiler().compile(parse(vmSource));
  new VirtualMachine(v=>vmOutput.push(v)).run(vmCode);
  assert.deepEqual(vmOutput,["VM OK",21]);
  const asyncSource=readFileSync(new URL("../examples/async.astra",import.meta.url),"utf8");
  assert.deepEqual(await execute(asyncSource),[42,20]);
});
test("supports list and task type aliases",async()=>assert.deepEqual(await execute(
  "value values: list<number> := [1, 2, 3]\nspeak values.length"
),[3]));

test("rejects invalid ITER_NEXT continuation jump targets",()=>{
  const halt={op:"HALT",args:[]};
  for(const target of [-1,2]){
    const code=[{op:"ITER_NEXT",args:["item",0,target,1]},halt];
    assert.throws(()=>validateBytecode(code),/invalid jump target/);
  }
});

test("supports immutable constants and rejects reassignment",async()=>{
  assert.deepEqual(await execute("const answer: number := 42\nspeak answer"),[42]);
  await assert.rejects(execute("const answer := 42\nanswer = 43"),/Cannot reassign constant/);
  assert.throws(()=>new TypeChecker().check(parse("const answer := 42\nanswer = 43")),/Cannot reassign constant/);
  assert.deepEqual(await execute("const values := [1]\nvalues.push(2)\nspeak values.length"),[2]);
});
test("supports default function parameters and ordered defaults",async()=>{
  assert.deepEqual(await execute(
    'fn greet(name: string, prefix: string = "Hello "): string\nreturn prefix + name\nend\nspeak greet("ASTRA")\nspeak greet("Ada", "Welcome ")'
  ),["Hello ASTRA","Welcome Ada"]);
  assert.deepEqual(await execute(
    "fn scale(base: number, factor: number = base): number\nreturn base * factor\nend\nspeak scale(4)\nspeak scale(4, 3)"
  ),[16,12]);
  await assert.rejects(execute("fn add(a, b = 1)\nreturn a + b\nend\nspeak add()"),/expects 1-2 argument/);
  assert.throws(()=>parse("fn invalid(a = 1, b)\nreturn a + b\nend"),/Required parameters cannot follow default parameters/);
  assert.equal(new TypeChecker().check(parse('fn greet(name: string, prefix: string = "Hello "): string\nreturn prefix + name\nend\nspeak greet("ASTRA")')).ok,true);
});
test("provides JSON parsing and serialization through std/json",async()=>{
  const jsonText=JSON.stringify('{"name":"Ada","scores":[3,5]}');
  const prettyText=JSON.stringify('{"ok":true}');
  const source=[
    'import "std/json" as json',
    'value data := json.parse('+jsonText+')',
    'speak data["name"]',
    'speak data["scores"][1]',
    'speak json.stringify(data)'
  ].join("\n");
  assert.deepEqual(await execute(source),["Ada",5,'{"name":"Ada","scores":[3,5]}']);
  const prettySource=[
    'import "std/json" as json',
    'value data := json.parse('+prettyText+')',
    'speak json.stringify(data, 2)'
  ].join("\n");
  assert.deepEqual(await execute(prettySource),['{\n  "ok": true\n}']);
  await assert.rejects(execute('import "std/json" as json\nspeak json.parse("{bad}")'),/JSON|position|property/i);
  await assert.rejects(execute('import "std/json" as json\nvalue data := {1: "not a JSON key"}\nspeak json.stringify(data)'),/string map keys/);
});
test("supports ascending, descending and bounded std/sequence ranges",async()=>{
  assert.deepEqual(await execute(
    'import "std/sequence" as seq\nfor n in seq.range(1, 4) do\nspeak n\nend\nfor n in seq.range(5, 0, -2) do\nspeak n\nend'
  ),[1,2,3,5,3,1]);
  await assert.rejects(execute('import "std/sequence" as seq\nseq.range(0, 5, 0)'),/non-zero safe integer step/);
});

test("VM functions support calls, recursion, closures and interpreter parity",async()=>{
  const source=[
    "fn factorial(n: number): number",
    "if n <= 1 then",
    "return 1",
    "end",
    "return n * factorial(n - 1)",
    "end",
    "fn makeAdder(base: number)",
    "fn add(item: number): number",
    "return base + item",
    "end",
    "return add",
    "end",
    "value addFive := makeAdder(5)",
    "speak factorial(6)",
    "speak addFive(8)"
  ].join("\n");
  const interpreted=await execute(source),compiled=parse(source),output=[];
  const code=new BytecodeCompiler().compile(compiled);
  const result=new VirtualMachine(value=>output.push(value)).run(code);
  assert.deepEqual(output,interpreted);
  assert.deepEqual(output,[720,13]);
  assert.equal(result.environment.get("addFive")?.kind,"bytecode-function");
});
test("VM and interpreter return boolean values for short-circuit operators",async()=>{
  const source='speak 5 and 7\nspeak 0 or "fallback"\nspeak 5 or 7\nspeak 0 and 9';
  const interpreted=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(interpreted,[true,true,true,false]);
  assert.deepEqual(output,interpreted);
});
test("VM and interpreter agree on runtime arithmetic errors",async()=>{
  const source="fn divide(a, b)\nreturn a / b\nend\nspeak divide(4, 0)";
  await assert.rejects(execute(source),/Division by zero/);
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/Division by zero/);
});
test("bytecode validator rejects stack underflow, stack leaks and malformed functions",()=>{
  assert.throws(()=>validateBytecode([{op:"POP",args:[]},{op:"HALT",args:[]}]),/stack underflow/);
  assert.throws(()=>validateBytecode([{op:"CONST",args:[1]},{op:"HALT",args:[]}]),/non-empty stack/);
  assert.throws(()=>validateBytecode([
    {op:"MAKE_FUNCTION",args:["broken",2,2,[]]},
    {op:"HALT",args:[]}
  ]),/function metadata/);
});
test("VM enforces runtime types for declarations, assignments, parameters, returns and aliases",async()=>{
  const invalidPrograms=[
    'value score: number := "bad"',
    'value score: number := 1\nscore = "bad"',
    'fn add(item: number): number\nreturn item + 1\nend\nspeak add("bad")',
    'fn bad(): number\nreturn "bad"\nend\nspeak bad()',
    'type Score = number\nvalue score: Score := "bad"'
  ];
  for(const source of invalidPrograms){
    await assert.rejects(execute(source),/Type error/);
    assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/type error/i);
  }
  const valid='type Score = number\nfn identity<T>(item: T): T\nreturn item\nend\nvalue score: Score := 42\nspeak identity(score)';
  const interpreted=await execute(valid),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(valid)));
  assert.deepEqual(output,interpreted);
});

test("type checker validates nested closure declarations, self fields and unknown assignments",()=>{
  const closure=parse([
    "fn outer(base: number)",
    "fn add(item: number): number",
    "return base + item",
    "end",
    "return add(2)",
    "end",
    "value result: number := outer(40)"
  ].join("\n"));
  assert.equal(new TypeChecker().check(closure).ok,true);
  assert.throws(()=>new TypeChecker().check(parse("missing = 1")),/Unknown identifier missing/);
  assert.throws(()=>new TypeChecker().check(parse("value count := 1\nvalue count := 2")),/already declared/);
  assert.equal(new TypeChecker().check(parse('value count := 1\nif true then\nvalue count := "shadow"\nend\nspeak count')).ok,true);
  assert.throws(()=>new TypeChecker().check(parse([
    "class Counter",
    "fn init(self, start: number)",
    "self.count = start",
    "end",
    "fn rename(self)",
    'self.count = "wrong"',
    "end",
    "end"
  ].join("\n"))),/member type number/);
});
test("mutable generic collection types are invariant",()=>{
  assert.throws(()=>new TypeChecker().check(parse("value numbers: array<number> := [1]\nvalue widened: array<any> := numbers")),/Cannot assign array<number> to array<any>/);
  assert.throws(()=>new TypeChecker().check(parse('value scores: map<string, number> := {"Ada": 1}\nvalue widened: map<any, any> := scores')),/Cannot assign map<string,number> to map<any,any>/);
});
test("typed collections stay protected through dynamic aliases in interpreter and VM",async()=>{
  const programs=[
    'value numbers: array<number> := [1]\nvalue dynamic: any := numbers\ndynamic.push("bad")',
    'value numbers: array<number> := [1]\nvalue dynamic: any := numbers\ndynamic[0] = "bad"',
    'value scores: map<string, number> := {"Ada": 1}\nvalue dynamic: any := scores\ndynamic.set("Ada", "bad")',
    'value scores: map<string, number> := {"Ada": 1}\nvalue dynamic: any := scores\ndynamic["Grace"] = "bad"'
  ];
  for(const source of programs){
    await assert.rejects(execute(source),/Type error/);
    assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/type error/i);
  }
});
test("generic collection parameters retain concrete runtime mutation constraints",async()=>{
  const source=[
    "fn identityItems<T>(items: array<T>): array<T>",
    "return items",
    "end",
    "value numbers := identityItems([1])",
    "value dynamic: any := numbers",
    'dynamic.push("bad")'
  ].join("\n");
  await assert.rejects(execute(source),/Type error/);
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/type error/i);
});
test("Map.get returns null for missing keys in interpreter and VM",async()=>{
  const source='value data := {"present": 7}\nspeak data.get("missing")';
  const interpreted=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(interpreted,[null]);
  assert.deepEqual(output,interpreted);
});
test("VM constants cannot be reassigned",()=>{
  const source="const limit := 10\nlimit = 11";
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/cannot reassign constant/);
});

test("strips a leading UTF-8 BOM and preserves source positions",()=>{
  const ast=parse("\uFEFFspeak 1 + 2");
  assert.equal(ast.body[0].line,1);
  assert.equal(ast.body[0].column,1);
  assert.equal(ast.body[0].value.line,1);
});
test("CLI diagnostics include source path, line and column",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-diagnostic-"));
  try{
    const file=join(dir,"bad.astra");
    writeFileSync(file,'speak "unterminated\n',"utf8");
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"run",file],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.ok(result.stderr.includes(file));
    assert.match(result.stderr,/:1:\d+:/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("type checker rejects invalid numeric unary operators with locations",()=>{
  assert.throws(()=>new TypeChecker().check(parse('speak -"text"')),error=>{
    assert.match(error.message,/Unary operator - expects number/);
    assert.match(error.message,/line 1, column/);
    return true;
  });
});
test("CLI type diagnostics include file path, line and column",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-type-location-"));
  try{
    const file=join(dir,"bad-type.astra");
    writeFileSync(file,'value score: number := "not a number"\n',"utf8");
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"check",file],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.ok(result.stderr.includes(file+":1:1:"));
    assert.match(result.stderr,/Cannot assign string to number/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("VM compile diagnostics include source path, line and column",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-compile-location-"));
  try{
    const file=join(dir,"unsupported.astra");
    writeFileSync(file,"speak 1\nreturn 2\n","utf8");
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm",file],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.ok(result.stderr.includes(file+":2:1:"));
    assert.match(result.stderr,/unsupported statement/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package manager resolves local transitive dependencies and verifies integrity",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-tree-"));
  try{
    const project=join(dir,"project"),root=join(dir,"rootlib"),dependency=join(root,"vendor","core");
    mkdirSync(project);mkdirSync(dependency,{recursive:true});
    writeFileSync(join(dependency,"astra-package.json"),JSON.stringify({name:"core",version:"2.0.0",entry:"main.astra"}));
    writeFileSync(join(dependency,"main.astra"),'export value answer := 42\n');
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({name:"rootlib",version:"1.0.0",entry:"main.astra",dependencies:{core:{path:"vendor/core",version:"2.0.0"}}}));
    writeFileSync(join(root,"main.astra"),'import "core" as core\nexport value result := core.answer\n');
    const pm=new PackageManager(project);
    await pm.init("test-app");
    await pm.add("rootlib",root);
    const manifest=await pm.readManifest(),lock=await pm.install();
    assert.deepEqual(Object.keys(manifest.dependencies).sort(),["core","rootlib"]);
    assert.match(lock.packages.core.integrity,/^sha256-[a-f0-9]{64}$/);
    writeFileSync(join(project,"packages","core","main.astra"),'export value answer := 99\n');
    await assert.rejects(pm.install(),/Package integrity check failed: core/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("package manager rejects corrupted lockfiles and missing package sources",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-lock-"));
  try{
    const pm=new PackageManager(dir);await pm.init("test-app");
    writeFileSync(join(dir,"astra.lock.json"),"{broken","utf8");
    await assert.rejects(pm.install(),/Cannot read astra.lock.json/);
    writeFileSync(join(dir,"astra.lock.json"),JSON.stringify({lockVersion:2,project:{name:"test-app",version:"1.0.0"},packages:{}}),"utf8");
    await assert.rejects(pm.add("missing",join(dir,"not-found")),/ENOENT|no such file|Local package/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("debugger events expose source positions and visible local values",async()=>{
  const events=[],output=[];
  const interpreter=new Interpreter(value=>output.push(value),{
    debugger:async(event,runtime)=>{
      const visible=new Map();let scope=runtime.env;
      while(scope){for(const [name,value] of scope.values??[])if(!visible.has(name))visible.set(name,value);scope=scope.parent;}
      events.push({node:event.node,line:event.line,column:event.column,score:visible.get("score")});
    }
  });
  await interpreter.run(parse("value score := 42\nspeak score"));
  assert.ok(events.some(event=>event.node==="Speak"&&event.line===2&&event.column===1&&event.score===42));
  assert.deepEqual(output,[42]);
});

test("type checker infers unannotated function and method return types",()=>{
  const valid=parse([
    "fn increment(n: number)",
    "return n + 1",
    "end",
    "value answer: number := increment(41)",
    "class Counter",
    "fn read(self)",
    "return 42",
    "end",
    "end",
    "value counter := Counter()",
    "value result: number := counter.read()"
  ].join("\n"));
  assert.equal(new TypeChecker().check(valid).ok,true);
  const invalid=parse([
    "fn label()",
    'return "not a number"',
    "end",
    "value score: number := label()"
  ].join("\n"));
  assert.throws(()=>new TypeChecker().check(invalid),/Cannot assign string to number/);
});
test("type checker validates generic annotations, typed index writes and collection methods",()=>{
  assert.throws(()=>new TypeChecker().check(parse('value values: array<number> := [1]\nvalues[0] = "bad"')),/Cannot assign string to indexed value type number/);
  assert.throws(()=>new TypeChecker().check(parse('value values: array<number> := [1]\nvalues.push("bad")')),/expects number, got string/);
  assert.throws(()=>new TypeChecker().check(parse('value scores: map<string, number> := {"Ada": 10}\nscores.set("Ada", "bad")')),/expects number, got string/);
  assert.throws(()=>new TypeChecker().check(parse('value values: array<number, string> := []')),/expects 1 type argument/);
  assert.throws(()=>new TypeChecker().check(parse('type UnknownList = array<MissingType>')),/Unknown type MissingType/);
  assert.equal(new TypeChecker().check(parse('value pieces: array<string> := "a,b".split(",")')).ok,true);
});

test("type checker infers union returns for heterogeneous function branches",()=>{
  const source=[
    "fn choose(flag: boolean)",
    "if flag then",
    "return 1",
    "else",
    'return "one"',
    "end",
    "end",
    "value result: number | string := choose(true)"
  ].join("\n");
  assert.equal(new TypeChecker().check(parse(source)).ok,true);
  assert.throws(()=>new TypeChecker().check(parse(source.replace("number | string","number"))),/Cannot assign number \| string to number/);
});

test("VM CLI errors include source path, line and column",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-location-"));
  try{
    const file=join(dir,"bad.astra");
    writeFileSync(file,"speak 10 / 0\n","utf8");
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm",file],{encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.ok(result.stderr.includes(file));
    assert.match(result.stderr,/:1:\d+:/);
    assert.match(result.stderr,/Division by zero/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("VM classes support fields, constructors, methods and interpreter parity",async()=>{
  const source=[
    "class Counter",
    "fn init(self, start: number)",
    "self.value = start",
    "end",
    "fn add(self, amount: number): number",
    "self.value += amount",
    "return self.value",
    "end",
    "end",
    "value counter := Counter(10)",
    "speak counter.add(5)",
    "speak counter.value"
  ].join("\n");
  const expected=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,expected);
  assert.deepEqual(output,[15,15]);
});
test("VM classes support inherited constructors and super method dispatch",async()=>{
  const source=[
    "class Animal",
    "fn init(self, name: string)",
    "self.name = name",
    "end",
    "fn speak(self)",
    "return self.name",
    "end",
    "end",
    "class Dog extends Animal",
    "fn speak(self)",
    'return super.speak() + " dog"',
    "end",
    "end",
    'value pet := Dog("Mochi")',
    "speak pet.speak()"
  ].join("\n");
  const expected=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,expected);
  assert.deepEqual(output,["Mochi dog"]);
});
test("bytecode validator checks class method metadata",()=>{
  assert.throws(()=>validateBytecode([
    {op:"MAKE_CLASS",args:["Broken",null,[{name:"method",entry:-1,end:1,params:["self"]}]]},
    {op:"HALT",args:[]}
  ]),/class method metadata/);
});

test("VM try/catch handles thrown values and runtime errors",async()=>{
  const source=[
    "fn fail()",
    'throw "failure value"',
    "end",
    "try",
    "fail()",
    "catch problem",
    'speak "caught: " + problem',
    "end",
    "try",
    "speak 1 / 0",
    "catch issue",
    'speak "runtime: " + issue',
    "end"
  ].join("\n");
  const expected=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,expected);
  assert.deepEqual(output,["caught: failure value","runtime: Division by zero"]);
});
test("VM executes finally on normal completion",()=>{
  const source='try\nspeak "work"\nfinally\nspeak "cleanup"\nend';
  const output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,["work","cleanup"]);
});
test("bytecode validator rejects invalid exception handler targets",()=>{
  assert.throws(()=>validateBytecode([
    {op:"TRY_BEGIN",args:[99]},
    {op:"HALT",args:[]}
  ]),/jump target/);
});

test("VM imports file modules and calls exported functions",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-module-"));
  try{
    writeFileSync(join(dir,"helpers.astra"),[
      "export value answer := 40",
      "export fn double(n: number)",
      "return n * 2",
      "end"
    ].join("\n"),"utf8");
    const source='import "helpers.astra" as helpers\nspeak helpers.answer\nspeak helpers.double(21)';
    const expected=await execute(source,{baseDir:dir,projectDir:dir}),output=[];
    const code=new BytecodeCompiler().compile(parse(source));
    const trace=[];
    let vmError=null;
    try{new VirtualMachine(value=>output.push(value),{baseDir:dir,projectDir:dir,trace:event=>trace.push(event)}).run(code);}
    catch(error){vmError=error;}
    assert.equal(vmError,null,"VM trace: "+JSON.stringify(trace));
    const operations=trace.map(event=>event.op);
    assert.deepEqual(operations.slice(0,4),["IMPORT","LOAD","GET_MEMBER","PRINT"]);
    assert.ok(operations.includes("CALL"));
    const printEvents=trace.filter(event=>event.op==="PRINT");
    assert.equal(printEvents.length,2);
    assert.ok(printEvents.every(event=>event.stackDepth===0));
    assert.deepEqual(output,expected);
    assert.deepEqual(output,[40,42]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("VM rejects file module path traversal",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-module-security-"));
  try{
    const source='import "../outside.astra" as outside';
    const code=new BytecodeCompiler().compile(parse(source));
    assert.throws(()=>new VirtualMachine(()=>{},{baseDir:dir,projectDir:dir}).run(code),/escapes project directory/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("VM imported functions propagate exceptions into caller try/catch",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-module-throw-"));
  try{
    writeFileSync(join(dir,"fail.astra"),[
      "export fn fail()",
      'throw "module failure"',
      "end"
    ].join("\n"),"utf8");
    const source=[
      'import "fail.astra" as failModule',
      "try",
      "failModule.fail()",
      "catch problem",
      'speak "caught: " + problem',
      "end"
    ].join("\n");
    const output=[];
    const code=new BytecodeCompiler().compile(parse(source));
    new VirtualMachine(value=>output.push(value),{baseDir:dir,projectDir:dir}).run(code);
    assert.deepEqual(output,["caught: module failure"]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("VM rejects circular file module imports with a clear diagnostic",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-module-cycle-"));
  try{
    writeFileSync(join(dir,"a.astra"),'import "b.astra" as b\nexport value a := 1\n',"utf8");
    writeFileSync(join(dir,"b.astra"),'import "a.astra" as a\nexport value b := 2\n',"utf8");
    const source='import "a.astra" as a';
    const code=new BytecodeCompiler().compile(parse(source));
    assert.throws(()=>new VirtualMachine(()=>{},{baseDir:dir,projectDir:dir}).run(code),/circular module import detected/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("VM imports exported classes and executes their methods from module bytecode",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-module-class-"));
  try{
    writeFileSync(join(dir,"counter.astra"),[
      "export class Counter",
      "fn init(self, start: number)",
      "self.value = start",
      "end",
      "fn add(self, amount: number)",
      "self.value += amount",
      "return self.value",
      "end",
      "end"
    ].join("\n"),"utf8");
    const source=[
      'import "counter.astra" as library',
      "value counter := library.Counter(7)",
      "speak counter.add(5)",
      "speak counter.value"
    ].join("\n");
    const expected=await execute(source,{baseDir:dir,projectDir:dir}),output=[];
    new VirtualMachine(value=>output.push(value),{baseDir:dir,projectDir:dir}).run(new BytecodeCompiler().compile(parse(source)));
    assert.deepEqual(output,expected);
    assert.deepEqual(output,[12,12]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("formatter normalizes nested block indentation and is idempotent",()=>{
  const input=[
    'value label := "end"',
    "if true then",
    "speak label",
    "# keep this comment within the block",
    "if false then",
    'speak "inner"',
    "end",
    "else",
    'speak "outer"',
    "end",
    ""
  ].join("\r\n");
  const formatted=formatSource(input);
  assert.equal(formatted,[
    'value label := "end"',
    "if true then",
    "  speak label",
    "  # keep this comment within the block",
    "  if false then",
    '    speak "inner"',
    "  end",
    "else",
    '  speak "outer"',
    "end",
    ""
  ].join("\n"));
  assert.equal(formatSource(formatted),formatted);
  assert.equal(parse(formatted).body.length,2);
});
test("formatter rejects invalid syntax and invalid indentation settings",()=>{
  assert.throws(()=>formatSource('if true then\nspeak "missing end"'),/Expected end/);
  assert.throws(()=>formatSource("speak 1",{indentSize:0}),/indentSize/);
});
test("CLI format --write and --check use the canonical formatter",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-format-"));
  try{
    const file=join(dir,"sample.astra"),cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    writeFileSync(file,"if true then\nspeak 1\nend","utf8");
    const bad=spawnSync(process.execPath,[cli,"format",file,"--check"],{encoding:"utf8"});
    assert.notEqual(bad.status,0);
    const write=spawnSync(process.execPath,[cli,"format",file,"--write"],{encoding:"utf8"});
    assert.equal(write.status,0,write.stderr);
    const good=spawnSync(process.execPath,[cli,"format",file,"--check"],{encoding:"utf8"});
    assert.equal(good.status,0,good.stderr);
    assert.equal(readFileSync(file,"utf8"),"if true then\n  speak 1\nend");
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("bytecode validator rejects non-language constants, unknown operators and invalid iterator ids",()=>{
  const invalid=[
    [{op:"CONST",args:[{object:"not a literal"}]},{op:"HALT",args:[]}],
    [{op:"UNARY",args:["factorial"]},{op:"HALT",args:[]}],
    [{op:"BINARY",args:["??"]},{op:"HALT",args:[]}],
    [{op:"ITER_END",args:[-1]},{op:"HALT",args:[]}],
    [{op:"IMPORT",args:["","module"]},{op:"HALT",args:[]}]
  ];
  for(const code of invalid)assert.throws(()=>validateBytecode(code));
});
test("bytecode validator rejects jumps that cross function boundaries",()=>{
  const code=[
    {op:"MAKE_FUNCTION",args:["worker",3,5,[]]},
    {op:"POP",args:[]},
    {op:"JUMP",args:[3]},
    {op:"CONST",args:[null]},
    {op:"RETURN",args:[]},
    {op:"HALT",args:[]}
  ];
  assert.throws(()=>validateBytecode(code),/crosses function boundary/);
});
test("package manager protects required dependencies and verifies before adding",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-protect-"));
  try{
    const project=join(dir,"project"),root=join(dir,"root"),core=join(root,"vendor","core");
    mkdirSync(project);mkdirSync(root);mkdirSync(core,{recursive:true});
    writeFileSync(join(core,"astra-package.json"),JSON.stringify({name:"core",version:"1.0.0",entry:"main.astra"}));
    writeFileSync(join(core,"main.astra"),"export value answer := 42\n","utf8");
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({name:"root",version:"1.0.0",entry:"main.astra",dependencies:{core:{path:"vendor/core",version:"1.0.0"}}}));
    writeFileSync(join(root,"main.astra"),'import "core" as core\nexport value answer := core.answer\n',"utf8");
    const pm=new PackageManager(project);
    await pm.init("test-app");
    await pm.add("root",root);
    await assert.rejects(pm.remove("core"),/required by root/);
    writeFileSync(join(project,"packages","core","main.astra"),"export value answer := 99\n","utf8");
    const extra=join(dir,"extra");mkdirSync(extra);
    writeFileSync(join(extra,"astra-package.json"),JSON.stringify({name:"extra",version:"1.0.0",entry:"main.astra"}));
    writeFileSync(join(extra,"main.astra"),"export value extra := true\n","utf8");
    await assert.rejects(pm.add("extra",extra),/Package integrity check failed: core/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("VM standard modules support math, text, arrays, ranges and JSON",async()=>{
  const source=[
    'import "std/math" as math',
    'import "std/text" as text',
    'import "std/array" as arrays',
    'import "std/sequence" as sequence',
    'import "std/json" as json',
    "value values := [3, 1, 2]",
    'speak math.sqrt(81)',
    'speak math.PI',
    'speak text.upper("astra")',
    'speak text.join(values, "-")',
    "speak arrays.length(arrays.sort(values))",
    "for number in sequence.range(5, 0, -2) do",
    "speak number",
    "end",
    'value decoded := json.parse("{\\"score\\":42}")',
    'speak decoded["score"]',
    "speak json.stringify(decoded)"
  ].join("\n");
  const expected=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,expected);
  assert.deepEqual(output,[9,Math.PI,"ASTRA","3-1-2",3,5,3,1,42,'{"score":42}']);
});
test("VM runs std/async through the async execution API",async()=>{
  const source=['import "std/async" as async','speak await async.resolve("ready")'].join("\n");
  const output=[],code=new BytecodeCompiler().compile(parse(source));
  const result=await new VirtualMachine(value=>output.push(value)).runAsync(code);
  assert.deepEqual(output,["ready"]);
  assert.ok(result.steps>0);
});

test("VM functions support ordered default parameters with interpreter parity",async()=>{
  const source=[
    "fn scale(base: number, factor: number = base): number",
    "return base * factor",
    "end",
    'fn greet(name: string, prefix: string = "Hello "): string',
    "return prefix + name",
    "end",
    "speak scale(4)",
    "speak scale(4, 3)",
    'speak greet("ASTRA")',
    'speak greet("Ada", "Welcome ")'
  ].join("\n");
  const expected=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,expected);
  assert.deepEqual(output,[16,12,"Hello ASTRA","Welcome Ada"]);
});
test("VM class methods and constructors support default parameters",async()=>{
  const source=[
    "class Counter",
    "fn init(self, start: number = 10)",
    "self.value = start",
    "end",
    "fn add(self, amount: number = 2)",
    "self.value += amount",
    "return self.value",
    "end",
    "end",
    "value first := Counter()",
    "value second := Counter(5)",
    "speak first.add()",
    "speak second.add(4)"
  ].join("\n");
  const expected=await execute(source),output=[];
  new VirtualMachine(value=>output.push(value)).run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,expected);
  assert.deepEqual(output,[12,9]);
});

function executeVM(source,options={}){
  const output=[];
  const vm=new VirtualMachine(value=>output.push(value),options);
  const code=new BytecodeCompiler().compile(parse(source));
  vm.run(code);
  return output;
}

test("VM and interpreter match finally on normal completion and caught throws",async()=>{
  const normal=[
    'try',
    'speak "body"',
    'finally',
    'speak "cleanup"',
    'end',
    'speak "after"'
  ].join("\n");
  const thrown=[
    "try",
    'throw "failure"',
    "catch problem",
    'speak "caught: " + problem',
    "finally",
    'speak "cleanup"',
    "end"
  ].join("\n");
  assert.deepEqual(executeVM(normal),await execute(normal));
  assert.deepEqual(executeVM(thrown),await execute(thrown));
  assert.deepEqual(executeVM(normal),["body","cleanup","after"]);
  assert.deepEqual(executeVM(thrown),["caught: failure","cleanup"]);
});

test("VM and interpreter run finally before return, break and continue",async()=>{
  const returning=[
    "fn getValue()",
    "try",
    "return 7",
    "finally",
    'speak "return cleanup"',
    "end",
    "end",
    "speak getValue()"
  ].join("\n");
  const looping=[
    "value n := 0",
    "while n < 3 do",
    "try",
    "n += 1",
    "if n == 2 then",
    "continue",
    "end",
    "if n == 3 then",
    "break",
    "end",
    "finally",
    "speak n",
    "end",
    "end"
  ].join("\n");
  assert.deepEqual(executeVM(returning),await execute(returning));
  assert.deepEqual(executeVM(looping),await execute(looping));
  assert.deepEqual(executeVM(returning),["return cleanup",7]);
  assert.deepEqual(executeVM(looping),[1,2,3]);
});

test("VM and interpreter preserve exceptions through finally and allow finally to replace them",async()=>{
  const propagated=[
    "try",
    "try",
    'throw "original"',
    "finally",
    'speak "cleanup"',
    "end",
    "catch problem",
    "speak problem",
    "end"
  ].join("\n");
  const replaced=[
    "try",
    "try",
    'throw "original"',
    "finally",
    'throw "replacement"',
    "end",
    "catch problem",
    "speak problem",
    "end"
  ].join("\n");
  assert.deepEqual(executeVM(propagated),await execute(propagated));
  assert.deepEqual(executeVM(replaced),await execute(replaced));
  assert.deepEqual(executeVM(propagated),["cleanup","original"]);
  assert.deepEqual(executeVM(replaced),["replacement"]);
});

test("VM and interpreter support ordered default parameters and defaults using earlier parameters",async()=>{
  const source=[
    'fn greet(name: string, prefix: string = "Hello "): string',
    "return prefix + name",
    "end",
    "fn scale(base: number, factor: number = base): number",
    "return base * factor",
    "end",
    'speak greet("ASTRA")',
    'speak greet("Ada", "Welcome ")',
    "speak scale(4)",
    "speak scale(4, 3)"
  ].join("\n");
  assert.deepEqual(executeVM(source),await execute(source));
  assert.deepEqual(executeVM(source),["Hello ASTRA","Welcome Ada",16,12]);
});

test("VM and interpreter match nested finally execution order",async()=>{
  const source=[
    "try",
    "try",
    'speak "inner body"',
    "finally",
    'speak "inner cleanup"',
    "end",
    'speak "outer body"',
    "finally",
    'speak "outer cleanup"',
    "end"
  ].join("\n");
  assert.deepEqual(executeVM(source),await execute(source));
  assert.deepEqual(executeVM(source),["inner body","inner cleanup","outer body","outer cleanup"]);
});

async function executeVMAsync(source,options={}){
  const output=[];
  const vm=new VirtualMachine(value=>output.push(value),options);
  await vm.runAsync(new BytecodeCompiler().compile(parse(source)));
  return output;
}

test("VM async functions, await and std/async match interpreter values",async()=>{
  const source=[
    'import "std/async" as async',
    "async fn later(n: number = 21): number",
    "await async.sleep(1)",
    "return n * 2",
    "end",
    "value first := later()",
    "value second := later(10)",
    'value ready := async.resolve("ready")',
    "speak await first",
    "speak await second",
    "speak await ready"
  ].join("\n");
  assert.deepEqual(await executeVMAsync(source),await execute(source));
  assert.deepEqual(await executeVMAsync(source),[42,20,"ready"]);
});

test("VM async methods and constructors match interpreter behavior",async()=>{
  const source=[
    'import "std/async" as async',
    "class Worker",
    "async fn init(self)",
    'self.ready = await async.resolve(true)',
    "end",
    "async fn work(self, amount: number = 6): number",
    "return await async.resolve(amount * 7)",
    "end",
    "end",
    "value worker := Worker()",
    "speak worker.ready",
    "speak await worker.work()"
  ].join("\n");
  assert.deepEqual(await executeVMAsync(source),await execute(source));
  assert.deepEqual(await executeVMAsync(source),[true,42]);
});

test("VM async failures flow through catch and finally exactly like the interpreter",async()=>{
  const source=[
    "async fn fail()",
    'throw "async failure"',
    "end",
    "try",
    "await fail()",
    "catch problem",
    "speak problem",
    "finally",
    'speak "async cleanup"',
    "end"
  ].join("\n");
  assert.deepEqual(await executeVMAsync(source),await execute(source));
  assert.deepEqual(await executeVMAsync(source),["async failure","async cleanup"]);
});

test("synchronous VM entry point rejects awaited bytecode with a clear API hint",()=>{
  const source=[
    'import "std/async" as async',
    'speak await async.resolve("ready")'
  ].join("\n");
  const code=new BytecodeCompiler().compile(parse(source));
  assert.throws(()=>new VirtualMachine(()=>{}).run(code),/asynchronous bytecode requires runAsync/);
});

test("type checker proves explicit return coverage and detects unreachable statements",()=>{
  const valid=parse([
    "fn choose(flag: boolean): number",
    "if flag then",
    "return 1",
    "else",
    "return 2",
    "end",
    "end"
  ].join("\n"));
  assert.equal(new TypeChecker().check(valid).ok,true);
  assert.throws(()=>new TypeChecker().check(parse([
    "fn incomplete(flag: boolean): number",
    "if flag then",
    "return 1",
    "end",
    "end"
  ].join("\n"))),/may complete without returning number/);
  assert.throws(()=>new TypeChecker().check(parse([
    "fn unreachable()",
    "return 1",
    'speak "never"',
    "end"
  ].join("\n"))),/Unreachable code/);
});

test("type checker infers nested generic arguments and checks methods and constructors",()=>{
  const valid=parse([
    "fn first<T>(items: array<T>): T",
    "return items[0]",
    "end",
    "class Box",
    "fn init(self, initial: number)",
    "self.value = initial",
    "end",
    "fn add(self, amount: number = 1): number",
    "return self.value + amount",
    "end",
    "end",
    "value box := Box(4)",
    "value result: number := box.add()",
    "value item: number := first([1, 2, 3])"
  ].join("\n"));
  assert.equal(new TypeChecker().check(valid).ok,true);
  assert.throws(()=>new TypeChecker().check(parse([
    "fn same<T>(left: T, right: T): T",
    "return left",
    "end",
    'speak same(1, "two")'
  ].join("\n"))),/Generic type T has conflicting argument types/);
  assert.throws(()=>new TypeChecker().check(parse([
    "class Box",
    "fn init(self, initial: number)",
    "self.value = initial",
    "end",
    "fn read(self, scale: number)",
    "return self.value * scale",
    "end",
    "end",
    "value box := Box()",
    "speak box.read()"
  ].join("\n"))),/expects 1 arguments/);
});

test("type checker rejects incompatible comparison operand types",()=>{
  assert.throws(()=>new TypeChecker().check(parse('speak 1 < "one"')),/Cannot compare different types/);
});

test("package manager supports semver ranges and locks resolved exact versions",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-semver-ranges-"));
  try{
    const project=join(dir,"project"),root=join(dir,"root"),vendor=join(root,"vendor");
    mkdirSync(project);mkdirSync(vendor,{recursive:true});
    const dependencies=[
      ["caret","1.8.0","^1.2.0"],
      ["tilde","1.2.9","~1.2.0"],
      ["bounded","1.9.0",">=1.0.0 <2.0.0"],
      ["wildcard","1.2.3","1.2.x"],
      ["partial","1.2.7","1.2"]
    ];
    for(const [name,version] of dependencies){
      const folder=join(vendor,name);mkdirSync(folder);
      writeFileSync(join(folder,"astra-package.json"),JSON.stringify({name,version,entry:"main.astra"}));
      writeFileSync(join(folder,"main.astra"),"speak 1\n");
    }
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({
      name:"root",version:"1.0.0",entry:"main.astra",
      dependencies:Object.fromEntries(dependencies.map(([name,,range])=>[name,{path:"vendor/"+name,version:range}]))
    }));
    writeFileSync(join(root,"main.astra"),"speak 1\n");
    const manager=new PackageManager(project);
    await manager.init("demo");
    await manager.add("root",root);
    const manifest=await manager.readManifest();
    for(const [name,version] of dependencies)assert.equal(manifest.dependencies[name].version,version);
    const lock=await manager.install();
    for(const [name,version] of dependencies)assert.equal(lock.packages[name].version,version);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package manager rejects semantic version ranges that do not match",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-semver-reject-"));
  try{
    const project=join(dir,"project"),root=join(dir,"root"),dependency=join(root,"vendor","library");
    mkdirSync(project);mkdirSync(dependency,{recursive:true});
    writeFileSync(join(dependency,"astra-package.json"),JSON.stringify({name:"library",version:"2.1.0",entry:"main.astra"}));
    writeFileSync(join(dependency,"main.astra"),"speak 1\n");
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({
      name:"root",version:"1.0.0",entry:"main.astra",
      dependencies:{library:{path:"vendor/library",version:"^1.0.0"}}
    }));
    writeFileSync(join(root,"main.astra"),"speak 1\n");
    const manager=new PackageManager(project);await manager.init("demo");
    await assert.rejects(manager.add("root",root),/requires version/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package manager validates exact semantic version pins and transitive dependencies",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-version-pins-"));
  try{
    const project=join(dir,"project"),root=join(dir,"root"),vendor=join(root,"vendor"),base=join(vendor,"base");
    mkdirSync(project);mkdirSync(base,{recursive:true});
    writeFileSync(join(base,"astra-package.json"),JSON.stringify({name:"base",version:"1.0.0",entry:"main.astra"}));
    writeFileSync(join(base,"main.astra"),"export value base := 1\n");
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({
      name:"root",version:"1.0.0",entry:"main.astra",
      dependencies:{base:{path:"vendor/base",version:"2.0.0"}}
    }));
    writeFileSync(join(root,"main.astra"),"export value root := 2\n");
    const pm=new PackageManager(project);
    await pm.init("demo");
    await assert.rejects(pm.add("root",root),/requires version 2.0.0 but found 1.0.0/);
    writeFileSync(join(project,"astra.json"),JSON.stringify({name:"demo",version:"1.0",entry:"main.astra",dependencies:{}}));
    await assert.rejects(pm.readManifest(),/exact semantic version/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package manager resolves recursive cycles and rejects same-version content conflicts",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-cycle-"));
  try{
    const project=join(dir,"project"),a=join(dir,"a"),b=join(a,"vendor","b"),nestedA=join(b,"vendor","a");
    mkdirSync(project);mkdirSync(nestedA,{recursive:true});
    writeFileSync(join(a,"astra-package.json"),JSON.stringify({name:"a",version:"1.0.0",entry:"main.astra",dependencies:{b:{path:"vendor/b",version:"1.0.0"}}}));
    writeFileSync(join(a,"main.astra"),"export value a := 1\n");
    writeFileSync(join(b,"astra-package.json"),JSON.stringify({name:"b",version:"1.0.0",entry:"main.astra",dependencies:{a:{path:"vendor/a",version:"1.0.0"}}}));
    writeFileSync(join(b,"main.astra"),"export value b := 2\n");
    writeFileSync(join(nestedA,"astra-package.json"),JSON.stringify({name:"a",version:"1.0.0",entry:"main.astra",dependencies:{b:{path:"vendor/b",version:"1.0.0"}}}));
    writeFileSync(join(nestedA,"main.astra"),"export value a := 3\n");
    const pm=new PackageManager(project);await pm.init("demo");
    await assert.rejects(pm.add("a",a),/Circular local package dependency/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package manager rejects stale and extra lockfile package entries",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-lock-extra-"));
  try{
    const project=join(dir,"project"),library=join(dir,"library");
    mkdirSync(project);mkdirSync(library);
    writeFileSync(join(library,"astra-package.json"),JSON.stringify({name:"locked",version:"1.2.3",entry:"main.astra"}));
    writeFileSync(join(library,"main.astra"),"export value answer := 42\n");
    const pm=new PackageManager(project);await pm.init("demo");await pm.add("locked",library);
    const lock=JSON.parse(readFileSync(join(project,"astra.lock.json"),"utf8"));
    lock.packages.ghost={version:"1.0.0",path:"packages/ghost",entry:"main.astra",integrity:"sha256-"+"0".repeat(64)};
    writeFileSync(join(project,"astra.lock.json"),JSON.stringify(lock));
    await assert.rejects(pm.install(),/Lockfile dependency set does not match astra.json/);
    lock.packages=Object.fromEntries(Object.entries(lock.packages).filter(([name])=>name!=="ghost"));
    lock.project.name="other";
    writeFileSync(join(project,"astra.lock.json"),JSON.stringify(lock));
    await assert.rejects(pm.install(),/Project metadata does not match astra.lock.json/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("CLI executes asynchronous programs through the VM",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-cli-async-vm-"));
  try{
    const file=join(dir,"async.astra");
    writeFileSync(file,[
      'import "std/async" as async',
      "async fn answer(amount: number = 42): number",
      "return await async.resolve(amount)",
      "end",
      "speak await answer()"
    ].join("\n"),"utf8");
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"vm",file],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/42/);
    assert.match(result.stdout,/VM finished/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("CLI package errors identify the manifest without inventing a source position",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-cli-pkg-diagnostic-"));
  try{
    writeFileSync(join(dir,"astra.json"),JSON.stringify({name:"bad",version:"1.0",entry:"main.astra",dependencies:{}}));
    const cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    const result=spawnSync(process.execPath,[cli,"pkg","install"],{cwd:dir,encoding:"utf8"});
    assert.notEqual(result.status,0);
    assert.ok(result.stderr.includes(join(dir,"astra.json")+":"));
    assert.doesNotMatch(result.stderr,/:1:1:/);
    assert.match(result.stderr,/exact semantic version/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("formatter preserves async, finally, default parameters, classes and generics idempotently",()=>{
  const source=[
    "class Box",
    "async fn resolve<T>(self, items: array<T>, fallback: T = items[0]): T",
    "try",
    "return await async.resolve(fallback)",
    "finally",
    'speak "cleanup"',
    "end",
    "end",
    "end"
  ].join("\n")+"\n";
  const formatted=formatSource(source);
  assert.equal(formatSource(formatted),formatted);
  assert.doesNotThrow(()=>parse(formatted));
  assert.match(formatted,/async fn resolve<T>/);
  assert.match(formatted,/finally/);
});


test("package manager rejects a symlinked packages root that escapes the project",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-symlink-root-"));
  try{
    const project=join(dir,"project"),outside=join(dir,"outside");
    mkdirSync(project);mkdirSync(outside);
    try{symlinkSync(outside,join(project,"packages"),"junction");}
    catch(error){if(["EPERM","EACCES","ENOTSUP","UNKNOWN"].includes(error.code)){t.skip("directory symlinks are unavailable on this platform");return;}throw error;}
    const pm=new PackageManager(project);
    await assert.rejects(pm.install(),/packages directory must be a real directory|packages directory resolves outside/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package add rolls back copied folders and metadata when lockfile update fails",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-transaction-"));
  try{
    const project=join(dir,"project"),library=join(dir,"library");
    mkdirSync(project);mkdirSync(library);
    writeFileSync(join(library,"astra-package.json"),JSON.stringify({name:"rollback",version:"1.0.0",entry:"main.astra"}));
    writeFileSync(join(library,"main.astra"),"export value answer := 42\n");
    const pm=new PackageManager(project);
    await pm.init("demo");
    await pm.install();
    const originalManifest=readFileSync(join(project,"astra.json"),"utf8");
    const originalLock=readFileSync(join(project,"astra.lock.json"),"utf8");
    pm.install=async()=>{};
    pm.writeLock=async()=>{throw new Error("forced lockfile failure");};
    await assert.rejects(pm.add("rollback",library),/forced lockfile failure/);
    assert.equal(existsSync(join(project,"packages","rollback")),false);
    assert.equal(readFileSync(join(project,"astra.json"),"utf8"),originalManifest);
    assert.equal(readFileSync(join(project,"astra.lock.json"),"utf8"),originalLock);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test("CLI compile and VM commands run static type checks before compilation",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-cli-typecheck-"));
  try{
    const file=join(dir,"invalid.astra"),cli=fileURLToPath(new URL("../bin/astra.js",import.meta.url));
    writeFileSync(file,'speak 1 < "one"',"utf8");
    for(const command of ["compile","vm"]){
      const result=spawnSync(process.execPath,[cli,command,file],{encoding:"utf8"});
      assert.notEqual(result.status,0,command+" should reject a type-invalid program");
      assert.match(result.stderr,/Cannot compare different types/);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test("VM matches interpreter collection and string member methods",async()=>{
  const source='value values := [1, 2]\nvalues.push(3)\nspeak values.includes(2)\nspeak values.join("-")\nspeak values.slice(1, 3).join(",")\nspeak values.pop()\nvalue word := " Astra "\nspeak word.trim().upper()\nspeak word.lower().includes("astra")\nspeak word.replace("A", "X")\nvalue data := {"a": 1}\ndata.set("b", 2)\nspeak data.get("b")\nspeak data.has("a")\nspeak data.keys().join(",")\nspeak data.values().join(",")\nspeak data.entries().length\nspeak data.delete("a")\nspeak data.size';
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  await new Interpreter(v=>interpreterOutput.push(v)).run(ast);
  new VirtualMachine(v=>vmOutput.push(v)).run(new BytecodeCompiler().compile(ast));
  assert.deepEqual(vmOutput,interpreterOutput);
  assert.deepEqual(vmOutput,[true,"1-2-3","2,3",3,"ASTRA",true," Xstra ",2,true,"a,b","1,2",2,true,1]);
});


test("std/random provides Python-style APIs consistently in interpreter and VM",async()=>{
  const source='import "std/random" as rng\nrng.seed(12345)\nspeak rng.random()\nspeak rng.integer(1, 6)\nspeak rng.randint(1, 6)\nspeak rng.uniform(2, 4)\nspeak rng.randrange(1, 20, 3)\nspeak rng.choice(["a", "b", "c"])\nspeak rng.choices([1, 2, 3], 5)\nvalue values := [1, 2, 3, 4, 5]\nrng.shuffle(values)\nspeak values\nspeak rng.sample([1, 2, 3, 4, 5], 3)';
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  await new Interpreter(v=>interpreterOutput.push(v)).run(ast);
  new VirtualMachine(v=>vmOutput.push(v)).run(new BytecodeCompiler().compile(ast));
  assert.deepEqual(vmOutput,interpreterOutput);
  assert.equal(typeof vmOutput[0],"number");assert.ok(vmOutput[0]>=0&&vmOutput[0]<1);
  assert.ok(Number.isInteger(vmOutput[1])&&vmOutput[1]>=1&&vmOutput[1]<=6);
  assert.ok(Number.isInteger(vmOutput[2])&&vmOutput[2]>=1&&vmOutput[2]<=6);
  assert.ok(vmOutput[3]>=2&&vmOutput[3]<=4);
  assert.ok([1,4,7,10,13,16,19].includes(vmOutput[4]));
  assert.ok(["a","b","c"].includes(vmOutput[5]));
  assert.equal(vmOutput[6].length,5);
  assert.equal(vmOutput[7].length,5);assert.deepEqual([...vmOutput[7]].sort(),[1,2,3,4,5]);
  assert.equal(vmOutput[8].length,3);assert.equal(new Set(vmOutput[8]).size,3);
});

test("std/random seed reproduces the same sequence",async()=>{
  const source='import "std/random" as rng\nrng.seed("repeatable")\nspeak rng.random()\nspeak rng.integer(-10, 10)\nspeak rng.choices([1, 2, 3], 4)';
  assert.deepEqual(await execute(source),await execute(source));
});

test("std/random validates invalid ranges and sample sizes",async()=>{
  await assert.rejects(execute('import "std/random" as rng\nspeak rng.randrange(5, 5)'),/non-empty range/);
  await assert.rejects(execute('import "std/random" as rng\nspeak rng.choice([])'),/empty array/);
  await assert.rejects(execute('import "std/random" as rng\nspeak rng.sample([1, 2], 3)'),/sample size/);
});

test("VM and interpreter agree on random.integer safe-integer boundary",async()=>{
  const source='import "std/random" as rng\nspeak rng.integer(9007199254740992, 9007199254740992)';
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  await new Interpreter(v=>interpreterOutput.push(v)).run(ast);
  new VirtualMachine(v=>vmOutput.push(v)).run(new BytecodeCompiler().compile(ast));
  assert.deepEqual(vmOutput,interpreterOutput);
  assert.deepEqual(vmOutput,[9007199254740992]);
});


test("type checker treats list and promise as collection and task aliases",()=>{
  const source='async fn fetchValue(): string\nreturn "ok"\nend\nvalue values: list<number> := [1, 2]\nvalue pending: promise<string> := fetchValue()';
  assert.equal(new TypeChecker().check(parse(source)).ok,true);
});


test("VM runAsync awaits top-level async work in imported modules",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-async-import-"));
  try{
    writeFileSync(join(dir,"async-module.astra"),'import "std/async" as async\nawait async.sleep(1)\nexport value answer := 42\n');
    const source='import "./async-module.astra" as mod\nspeak mod.answer';
    const ast=parse(source),expected=[],actual=[];
    await new Interpreter(v=>expected.push(v),{baseDir:dir,projectDir:dir}).run(ast);
    await new VirtualMachine(v=>actual.push(v),{baseDir:dir,projectDir:dir}).runAsync(new BytecodeCompiler().compile(ast));
    assert.deepEqual(actual,expected);
    assert.deepEqual(actual,[42]);
    assert.throws(()=>new VirtualMachine(()=>{},{baseDir:dir,projectDir:dir}).run(new BytecodeCompiler().compile(ast)),/asynchronous bytecode requires runAsync/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test("bytecode retains function and method type annotations",()=>{
  const code=new BytecodeCompiler().compile(parse([
    "fn typed(amount: number): string",
    'return "ok"',
    "end",
    "class Box",
    "fn read(self, fallback: string): number",
    "return 1",
    "end",
    "end"
  ].join("\n")));
  const fn=code.find(item=>item.op==="MAKE_FUNCTION");
  const serialized=JSON.parse(JSON.stringify(code));
  const restored=serialized.find(item=>item.op==="MAKE_FUNCTION");
  assert.equal(restored.args[3].params[0].annotation,"number");
  assert.equal(restored.args[3].returnType,"string");
  const klass=code.find(item=>item.op==="MAKE_CLASS");
  assert.equal(fn.args[3].params[0].annotation,"number");
  assert.equal(fn.args[3].returnType,"string");
  assert.equal(klass.args[2][0].params[1].annotation,"string");
  assert.equal(klass.args[2][0].returnType,"number");
});

test("bytecode validator rejects malformed function type metadata",()=>{
  const code=new BytecodeCompiler().compile(parse("fn typed(amount: number): string\nreturn \"ok\"\nend"));
  const fn=code.find(item=>item.op==="MAKE_FUNCTION");
  fn.args[3].params[0].annotation={invalid:true};
  assert.throws(()=>validateBytecode(code),/function metadata/);
});

test("bytecode validator rejects unmatched exception handler terminators",()=>{
  assert.throws(()=>validateBytecode([{op:"TRY_END",args:[]},{op:"HALT",args:[]}]),/TRY_END without matching TRY_BEGIN/);
  assert.throws(()=>validateBytecode([{op:"TRY_BEGIN",args:[1]},{op:"HALT",args:[]}]),/no matching TRY_END before its target|unterminated exception handler/);
});

test("bytecode validator rejects iterator cleanup without initialization",()=>{
  assert.throws(()=>validateBytecode([{op:"ITER_END",args:[7]},{op:"HALT",args:[] }]),/iterator cleanup without matching ITER_INIT/);
});

test("VM rejects async imports synchronously before imported side effects",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-sync-async-preflight-"));
  try{
    writeFileSync(join(dir,"module.astra"),'import "std/async" as async\nspeak "must-not-run"\nawait async.resolve(1)\nexport value answer := 1');
    const output=[],source='import "./module.astra" as mod';
    assert.throws(()=>new VirtualMachine(v=>output.push(v),{baseDir:dir,projectDir:dir}).run(new BytecodeCompiler().compile(parse(source))),/asynchronous bytecode requires runAsync/);
    assert.deepEqual(output,[]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("VM async module import failure clears cache after circular dependency",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-vm-async-cycle-"));
  try{
    writeFileSync(join(dir,"a.astra"),'import "./b.astra" as b\nexport value a := 1');
    writeFileSync(join(dir,"b.astra"),'import "./a.astra" as a\nexport value b := 2');
    const cache=new Map(),loading=new Set(),source='import "./a.astra" as a';
    await assert.rejects(new VirtualMachine(()=>{},{baseDir:dir,projectDir:dir,moduleCache:cache,loadingModules:loading}).runAsync(new BytecodeCompiler().compile(parse(source))),/circular module import/);
    assert.equal(cache.size,0);
    assert.equal(loading.size,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("interpreter and VM enforce shared async recursion limits",async()=>{
  const source='async fn descend(n: number): number\nif n <= 0 then\nreturn 0\nend\nreturn await descend(n - 1)\nend\nspeak await descend(8)';
  await assert.rejects(new Interpreter(()=>{},{maxCallDepth:3}).run(parse(source)),/call-depth limit exceeded/);
  await assert.rejects(new VirtualMachine(()=>{},{maxCallDepth:3}).runAsync(new BytecodeCompiler().compile(parse(source))),/call-depth limit exceeded/);
});


test("VM and interpreter preserve async module initialization order",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-module-init-order-"));
  try{
    writeFileSync(join(dir,"ordered.astra"),'import "std/async" as async\nspeak "module-start"\nawait async.resolve(0)\nspeak "module-end"\nexport value ready := true');
    const source='import "./ordered.astra" as ordered\nspeak "main"';
    const ast=parse(source),interpreterOutput=[],vmOutput=[];
    await new Interpreter(v=>interpreterOutput.push(v),{baseDir:dir,projectDir:dir}).run(ast);
    await new VirtualMachine(v=>vmOutput.push(v),{baseDir:dir,projectDir:dir}).runAsync(new BytecodeCompiler().compile(ast));
    assert.deepEqual(vmOutput,interpreterOutput);
    assert.deepEqual(vmOutput,["module-start","module-end","main"]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("interpreter and VM report circular async module imports and clear failed caches",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-module-cycle-parity-"));
  try{
    writeFileSync(join(dir,"a.astra"),'import "./b.astra" as b\nexport value a := 1');
    writeFileSync(join(dir,"b.astra"),'import "./a.astra" as a\nexport value b := 2');
    const source='import "./a.astra" as a',ast=parse(source);
    const interpreterCache=new Map(),interpreterLoading=new Set(),vmCache=new Map(),vmLoading=new Set();
    await assert.rejects(new Interpreter(()=>{},{baseDir:dir,projectDir:dir,moduleCache:interpreterCache,loadingModules:interpreterLoading}).run(ast),/Circular module import/);
    await assert.rejects(new VirtualMachine(()=>{},{baseDir:dir,projectDir:dir,moduleCache:vmCache,loadingModules:vmLoading}).runAsync(new BytecodeCompiler().compile(ast)),/circular module import/);
    assert.equal(interpreterCache.size,0);
    assert.equal(vmCache.size,0);
    assert.equal(interpreterLoading.size,0);
    assert.equal(vmLoading.size,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("interpreter and VM enforce instruction limits inside async loops",async()=>{
  const source='import "std/async" as async\nasync fn spin()\nwhile true do\nawait async.resolve(0)\nend\nend\nawait spin()';
  await assert.rejects(new Interpreter(()=>{},{maxSteps:80}).run(parse(source)),/execution-step limit exceeded/);
  await assert.rejects(new VirtualMachine(()=>{},{maxSteps:80}).runAsync(new BytecodeCompiler().compile(parse(source))),/instruction limit exceeded/);
});


test("bytecode validator rejects iterator continuation without a live iterator",()=>{
  assert.throws(()=>validateBytecode([
    {op:"ITER_NEXT",args:["item",3,1,1]},
    {op:"HALT",args:[]}
  ]),/ITER_NEXT without unique matching ITER_INIT/);
});

test("bytecode validator rejects exception handlers without a matching close before target",()=>{
  assert.throws(()=>validateBytecode([
    {op:"TRY_BEGIN",args:[2]},
    {op:"JUMP",args:[2]},
    {op:"HALT",args:[]}
  ]),/no matching TRY_END before its target/);
});


test("interpreter and VM enforce the same call-depth limit for synchronous recursion",async()=>{
  const source='fn descend(n: number): number\nif n <= 0 then\nreturn 0\nend\nreturn descend(n - 1)\nend\nspeak descend(8)';
  const interpreter=new Interpreter(()=>{},{maxCallDepth:3});
  const vm=new VirtualMachine(()=>{},{maxCallDepth:3});
  await assert.rejects(interpreter.run(parse(source)),/call-depth limit exceeded/);
  assert.equal(interpreter.budget.callDepth,0);
  assert.throws(()=>vm.run(new BytecodeCompiler().compile(parse(source))),/call-depth limit exceeded/);
  assert.equal(vm.budget.callDepth,0);
});

test("VM releases synchronous call-depth budget when an exception is caught",()=>{
  const source='fn fail()\nthrow "failure"\nend\ntry\nfail()\ncatch error\nspeak error\nend';
  const output=[],vm=new VirtualMachine(v=>output.push(v),{maxCallDepth:2});
  vm.run(new BytecodeCompiler().compile(parse(source)));
  assert.deepEqual(output,["failure"]);
  assert.equal(vm.budget.callDepth,0);
});


test("supports union types in aliases, parameters, returns and generic collections",async()=>{
  const source=[
    "type Scalar = number | string",
    "fn echo<T>(item: T | null): T | null",
    "return item",
    "end",
    "value numeric: Scalar := 42",
    'value textual: Scalar := "ASTRA"',
    'value items: array<number | string> := [1, "two"]',
    "items.push(3)",
    "speak echo(textual)",
    "speak echo(null)",
    "speak items.length",
    "speak numeric"
  ].join("\n");
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  assert.equal(new TypeChecker().check(ast).ok,true);
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreterOutput,["ASTRA",null,3,42]);
  assert.deepEqual(vmOutput,interpreterOutput);
});

test("rejects values outside declared union types in checker and runtimes",async()=>{
  const source='value item: number | string := true';
  assert.throws(()=>new TypeChecker().check(parse(source)),/Cannot assign boolean to number \| string/);
  await assert.rejects(execute(source),/Type error: expected number \| string/);
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/type error, expected number \| string/i);
});

test("union collection constraints survive dynamic aliases in interpreter and VM",async()=>{
  const source=[
    'value items: array<number | string> := [1, "two"]',
    "value dynamic: any := items",
    "dynamic.push(true)"
  ].join("\n");
  await assert.rejects(execute(source),/Type error: expected number \| string/);
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(parse(source))),/type error, expected number \| string/i);
});

test("type checker detects circular aliases through union members",()=>{
  const source="type First = Second | null\ntype Second = First";
  assert.throws(()=>new TypeChecker().check(parse(source)),/Circular type alias/);
});


test("dynamic any collection views accept union-valued maps without losing runtime constraints",async()=>{
  const source=[
    "fn widen(input: map<string, number | string>): map<string, any>",
    "return input",
    "end",
    'value mixed := {"count": 2, "name": "ASTRA"}',
    "value widened: map<string, any> := widen(mixed)",
    'speak widened.get("name")'
  ].join("\n");
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  assert.equal(new TypeChecker().check(ast).ok,true);
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreterOutput,["ASTRA"]);
  assert.deepEqual(vmOutput,interpreterOutput);
});


test("std/test assertions behave consistently in the interpreter and VM",async()=>{
  const source=[
    'import "std/test" as test',
    "test.assert(true)",
    "test.equal(2 + 2, 4)",
    'test.notEqual("a", "b")',
    'test.deepEqual([1, 2], [1, 2])',
    'test.contains("ASTRA", "TRA")',
    'test.contains([1, 2, 3], 2)',
    'test.contains({"name": "ASTRA"}, "name")'
  ].join("\n");
  const ast=parse(source),interpreterOutput=[],vmOutput=[];
  await new Interpreter(value=>interpreterOutput.push(value)).run(ast);
  await new VirtualMachine(value=>vmOutput.push(value)).runAsync(new BytecodeCompiler().compile(ast));
  assert.deepEqual(interpreterOutput,[]);
  assert.deepEqual(vmOutput,[]);
});

test("std/test reports assertion failures in both runtimes",async()=>{
  const source='import "std/test" as test\ntest.equal(1, 2, "expected mismatch")';
  await assert.rejects(execute(source),/expected mismatch/);
  const ast=parse(source);
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(ast)),/expected mismatch/);
});


test("union validation does not retain constraints from rejected union branches",async()=>{
  const source=[
    'value values: array<number> | array<string> := ["first"]',
    "value dynamic: any := values",
    'dynamic.push("second")',
    "speak values.length",
    "dynamic.push(3)"
  ].join("\n");
  await assert.rejects(execute(source),/Type error: expected string/);
  const ast=parse(source);
  assert.throws(()=>new VirtualMachine(()=>{}).run(new BytecodeCompiler().compile(ast)),/type error, expected string/i);
});


test("package manager supports local semver ranges and locks resolved exact versions",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-ranges-"));
  try{
    const project=join(dir,"project"),root=join(dir,"root"),base=join(root,"vendor","base");
    mkdirSync(project);mkdirSync(base,{recursive:true});
    writeFileSync(join(base,"astra-package.json"),JSON.stringify({name:"base",version:"2.4.1",entry:"main.astra"}));
    writeFileSync(join(base,"main.astra"),"export value base := 1\n");
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({
      name:"root",version:"1.0.0",entry:"main.astra",
      dependencies:{base:{path:"vendor/base",version:"^2.1.0"}}
    }));
    writeFileSync(join(root,"main.astra"),"export value root := 2\n");
    const pm=new PackageManager(project);await pm.init("range-app");
    await pm.add("root",root);
    const manifest=await pm.readManifest(),lock=await pm.install();
    assert.equal(manifest.dependencies.base.version,"2.4.1");
    assert.equal(lock.packages.base.version,"2.4.1");
    const rootMeta=JSON.parse(readFileSync(join(project,"packages","root","astra-package.json"),"utf8"));
    assert.equal(rootMeta.dependencies.base.version,"^2.1.0");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("package manager rejects out-of-range transitive local package versions",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-pkg-ranges-reject-"));
  try{
    const project=join(dir,"project"),root=join(dir,"root"),base=join(root,"vendor","base");
    mkdirSync(project);mkdirSync(base,{recursive:true});
    writeFileSync(join(base,"astra-package.json"),JSON.stringify({name:"base",version:"3.0.0",entry:"main.astra"}));
    writeFileSync(join(base,"main.astra"),"export value base := 1\n");
    writeFileSync(join(root,"astra-package.json"),JSON.stringify({
      name:"root",version:"1.0.0",entry:"main.astra",
      dependencies:{base:{path:"vendor/base",version:"~2.4.0"}}
    }));
    writeFileSync(join(root,"main.astra"),"export value root := 2\n");
    const pm=new PackageManager(project);await pm.init("range-reject-app");
    await assert.rejects(pm.add("root",root),/requires version/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
