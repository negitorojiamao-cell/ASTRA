import { readFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";

const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const documents=["README.md","README.ja.md",...(await readdir(join(root,"docs"))).filter(name=>name.endsWith(".md")).map(name=>"docs/"+name)];
const contents=new Map();
let checked=0;
let failed=false;

for(const document of documents){
  const path=join(root,document);
  const source=await readFile(path,"utf8");
  contents.set(document,source);
  const blocks=[...source.matchAll(/\x60\x60\x60astra\s*\r?\n([\s\S]*?)\r?\n\x60\x60\x60/g)];
  for(let index=0;index<blocks.length;index++){
    try{
      new Parser(new Lexer(blocks[index][1]).scan()).parse();
      checked++;
    }catch(error){
      console.error("Invalid ASTRA sample:",document,"block",index+1);
      console.error(error.message);
      failed=true;
    }
  }
}

const contracts=[
  {
    file:"docs/LANGUAGE_SPEC.md",
    required:["^1.2.0","astra lsp","--optimize","single-document","true branch of `and`","false branch of `or`"],
    forbidden:[
      "Dependency versions are exact local version pins;",
      "bytecode optimization, inheritance beyond single inheritance",
      "a full IDE debugger, a language server"
    ]
  },
  {
    file:"docs/LANGUAGE_SPEC_JA.md",
    required:["^1.2.0","astra lsp","--optimize","静的チェッカーは補助的な検査機能","単純な `== null` / `!= null` ガード"],
    forbidden:[
      "依存バージョンはローカルの完全一致指定です。",
      "バイトコード最適化・単一継承を超える継承",
      "公開パッケージレジストリ・semver依存解決"
    ]
  },
  {
    file:"README.md",
    required:["Project focus","semver ranges","--optimize","UNLICENSED","true branch of `and`","false branch of `or`","portable Node.js 22 x64 runtime","WINDOWS_SIGNING_PFX_BASE64","scheduled fuzz workflow"],
    forbidden:["The EXE is not a self-contained runtime","requires Node.js installed separately","Native code generation, bytecode optimization"]
  },
  {
    file:"README.ja.md",
    required:["プロジェクトの目的","--optimize","UNLICENSED","== null","ポータブルNode.js 22 x64","WINDOWS_SIGNING_PFX_BASE64","定期実行ワークフロー"],
    forbidden:["EXE単体にNode.js実行環境は内蔵されていません","GUIランチャーには別途Node.jsが必要","バイトコード最適化・ワーカースレッド並列処理"]
  },
  {
    file:"docs/ARCHITECTURE.md",
    required:["src/bytecode-compiler.js","src/bytecode-validator.js","src/bytecode-vm.js"],
    forbidden:["Compiler, validator and VM runtime (currently co-located)"]
  },
  {
    file:"docs/CLI.md",
    required:["npm run benchmark","median, p95 and mean execution time"],
    forbidden:[]
  },
  {
    file:"docs/WINDOWS_DISTRIBUTION.md",
    required:["Node.js 22 x64","WINDOWS_SIGNING_PFX_BASE64","WINDOWS_SIGNING_PFX_PASSWORD","UNLICENSED"],
    forbidden:["Node.js must be installed separately for the official ZIP"]
  },
  {
    file:"docs/ROADMAP.md",
    required:["caret","interpreter/VM conformance","UNLICENSED","not a substitute","bundles the Node.js 22 x64 runtime","WINDOWS_SIGNING_PFX_BASE64","scheduled deterministic fuzz workflow"],
    forbidden:["Semantic-version ranges, remote registry access"]
  }
];

for(const contract of contracts){
  const source=contents.get(contract.file);
  if(!source){
    console.error("Missing consistency document:",contract.file);
    failed=true;
    continue;
  }
  for(const phrase of contract.required){
    if(!source.toLowerCase().includes(phrase.toLowerCase())){
      console.error("Missing current capability or project-status text:",contract.file,JSON.stringify(phrase));
      failed=true;
    }
  }
  for(const phrase of contract.forbidden){
    if(source.toLowerCase().includes(phrase.toLowerCase())){
      console.error("Stale or contradictory documentation:",contract.file,JSON.stringify(phrase));
      failed=true;
    }
  }
}

const packageMetadata=JSON.parse(await readFile(join(root,"package.json"),"utf8"));
const fuzzWorkflow=await readFile(join(root,".github/workflows/fuzz-nightly.yml"),"utf8");
for(const phrase of ["schedule:","workflow_dispatch:","npm run test:fuzz:stress","ASTRA_FUZZ_ARITHMETIC_CASES","ASTRA_FUZZ_SOURCE_CASES","ASTRA_FUZZ_OPCODE_CASES","ASTRA_FUZZ_OPERAND_CASES","ASTRA_FUZZ_STATEFUL_CASES"]){
  if(!fuzzWorkflow.includes(phrase)){
    console.error("Scheduled fuzz workflow is missing required configuration:",JSON.stringify(phrase));
    failed=true;
  }
}
if(!packageMetadata.scripts?.["test:fuzz:stress"]){
  console.error("package.json is missing test:fuzz:stress.");
  failed=true;
}
if(packageMetadata.license!=="UNLICENSED"){
  console.error("package.json must remain UNLICENSED until the owner selects a reuse license.");
  failed=true;
}
if(!packageMetadata.files?.includes("LICENSING.md")){
  console.error("npm package contents must include LICENSING.md.");
  failed=true;
}

if(failed)process.exit(1);
console.log("Parsed",checked,"ASTRA documentation sample(s) across",documents.length,"documents and verified",contracts.length,"documentation consistency contracts.");
