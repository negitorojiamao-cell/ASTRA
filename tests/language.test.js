import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";

function execute(source) {
  const output=[];
  const program=new Parser(new Lexer(source).scan()).parse();
  new Interpreter(v=>output.push(v)).run(program);
  return output;
}
test("prints strings and variables",()=>assert.deepEqual(execute('value name := "ASTRA"\nspeak name'),["ASTRA"]));
test("evaluates arithmetic precedence",()=>assert.deepEqual(execute("speak 2 + 3 * 4"),[14]));
test("runs if/else",()=>assert.deepEqual(execute('value n := 5\nif n > 3 then\nspeak "yes"\nelse\nspeak "no"\nend'),["yes"]));
test("runs while and compound assignment",()=>assert.deepEqual(execute("value n := 1\nwhile n <= 3 do\nspeak n\nn += 1\nend"),[1,2,3]));
test("rejects undeclared variables",()=>assert.throws(()=>execute("speak missing"),/Unknown variable/));
