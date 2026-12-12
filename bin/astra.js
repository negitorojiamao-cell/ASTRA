#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";

const VERSION="0.3.0";
const HELP=`ASTRA ${VERSION} - interpreted programming language

Usage:
  astra run <file.astra>     Execute an ASTRA program
  astra check <file.astra>   Parse and validate syntax without running it
  astra --version            Show version
  astra --help               Show this help
`;
async function main(){
  const [command,file]=process.argv.slice(2);
  if(command==="--version"||command==="-v"){console.log("ASTRA "+VERSION);return;}
  if(command==="--help"||command==="-h"){console.log(HELP);return;}
  if(!["run","check"].includes(command)||!file){console.error(HELP);process.exitCode=1;return;}
  const absolute=resolve(file);
  try{
    const source=await readFile(absolute,"utf8");
    const program=new Parser(new Lexer(source).scan()).parse();
    if(command==="check"){console.log("Syntax OK: "+file);return;}
    new Interpreter(console.log,{baseDir:dirname(absolute)}).run(program);
  }catch(error){
    console.error(`ASTRA error: ${error.message}`);
    process.exitCode=1;
  }
}
main();
