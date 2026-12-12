#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";

const VERSION="0.2.0";
async function main(){
  const [command,file]=process.argv.slice(2);
  if(command==="--version"||command==="-v"){console.log("ASTRA "+VERSION);return;}
  if(command!=="run"||!file){console.log(`ASTRA ${VERSION}\nUsage: node ./bin/astra.js run <file.astra>\n       node ./bin/astra.js --version`);process.exitCode=1;return;}
  const absolute=resolve(file);
  try{
    const source=await readFile(absolute,"utf8");
    const program=new Parser(new Lexer(source).scan()).parse();
    new Interpreter(console.log,{baseDir:dirname(absolute)}).run(program);
  }catch(error){console.error(error.message);process.exitCode=1;}
}
main();
