import { readFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";

const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const documents=["README.md","README.ja.md",...(await readdir(join(root,"docs"))).filter(name=>name.endsWith(".md")).map(name=>"docs/"+name)];
let checked=0;
for(const document of documents){
  const path=join(root,document);
  const source=await readFile(path,"utf8");
  const blocks=[...source.matchAll(/\x60\x60\x60astra\s*\r?\n([\s\S]*?)\r?\n\x60\x60\x60/g)];
  for(let index=0;index<blocks.length;index++){
    const code=blocks[index][1];
    try{
      new Parser(new Lexer(code).scan()).parse();
      checked++;
    }catch(error){
      console.error("Invalid ASTRA sample:",document,"block",index+1);
      console.error(error.message);
      process.exitCode=1;
    }
  }
}
if(process.exitCode)process.exit(process.exitCode);
console.log("Parsed",checked,"ASTRA documentation sample(s) across",documents.length,"documents.");
