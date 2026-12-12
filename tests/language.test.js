import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";

function execute(source,options={}) {
  const output=[];
  const program=new Parser(new Lexer(source).scan()).parse();
  new Interpreter(v=>output.push(v),options).run(program);
  return output;
}
test("prints strings and variables",()=>assert.deepEqual(execute('value name := "ASTRA"\nspeak name'),["ASTRA"]));
test("evaluates arithmetic precedence",()=>assert.deepEqual(execute("speak 2 + 3 * 4"),[14]));
test("runs if/else",()=>assert.deepEqual(execute('value n := 5\nif n > 3 then\nspeak "yes"\nelse\nspeak "no"\nend'),["yes"]));
test("runs while and compound assignment",()=>assert.deepEqual(execute("value n := 1\nwhile n <= 3 do\nspeak n\nn += 1\nend"),[1,2,3]));
test("rejects undeclared variables",()=>assert.throws(()=>execute("speak missing"),/Unknown variable/));
test("defines and calls functions with return values",()=>assert.deepEqual(execute("fn add(a, b)\nreturn a + b\nend\nspeak add(7, 8)"),[15]));
test("supports recursive functions",()=>assert.deepEqual(execute("fn fact(n)\nif n <= 1 then\nreturn 1\nend\nreturn n * fact(n - 1)\nend\nspeak fact(5)"),[120]));
test("supports arrays, indexing and mutation",()=>assert.deepEqual(execute("value xs := [10, 20, 30]\nxs[1] = 99\nspeak xs[1]\nspeak xs.length"),[99,3]));
test("enforces declared types",()=>assert.throws(()=>execute('value age: number := "young"'),/Type error/));
test("supports type aliases",()=>assert.deepEqual(execute("type Score = number\nvalue points: Score := 42\nspeak points"),[42]));
test("imports exported module members",()=>{
  const dir=mkdtempSync(join(tmpdir(),"astra-test-"));
  try{
    mkdirSync(join(dir,"lib"));
    writeFileSync(join(dir,"lib","math.astra"),"export value base := 40\nexport fn twice(n)\nreturn n * 2\nend\n");
    const out=execute('import "lib/math.astra" as math\nspeak math.base\nspeak math.twice(21)',{baseDir:dir});
    assert.deepEqual(out,[40,42]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test("rejects wrong function argument count",()=>assert.throws(()=>execute("fn one(x)\nreturn x\nend\nspeak one()"),/expects 1 argument/));
