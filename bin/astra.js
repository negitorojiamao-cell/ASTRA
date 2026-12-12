#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";

async function main() {
  const [command,file] = process.argv.slice(2);
  if(command!=="run" || !file) {
    console.log("ASTRA v0.1.0\nUsage: node ./bin/astra.js run <file.astra>");
    process.exitCode=1; return;
  }
  try {
    const source=await readFile(file,"utf8");
    const tokens=new Lexer(source).scan();
    const program=new Parser(tokens).parse();
    new Interpreter().run(program);
  } catch(error) {
    console.error(error.message);
    process.exitCode=1;
  }
}
main();
