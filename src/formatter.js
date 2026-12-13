import { Lexer } from "./lexer.js";
import { Parser } from "./parser.js";

const OPENERS=new Set(["if","while","for","fn","class","try"]);
const CLAUSE_OPENERS=new Set(["else","catch","finally"]);
const CLOSERS=new Set(["end","else","catch","finally"]);

export function formatSource(source,options={}){
  if(typeof source!=="string")throw new TypeError("ASTRA formatter expects source text");
  const indentSize=options.indentSize??2;
  if(!Number.isInteger(indentSize)||indentSize<1||indentSize>8)throw new RangeError("ASTRA formatter indentSize must be an integer from 1 to 8");
  const normalized=source.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  const tokens=new Lexer(normalized).scan();
  new Parser(tokens).parse();
  const tokensByLine=new Map();
  for(const token of tokens){
    if(token.type==="EOF"||token.type==="NEWLINE")continue;
    const line=tokensByLine.get(token.line)??[];
    line.push(token);tokensByLine.set(token.line,line);
  }
  const hasFinalNewline=normalized.endsWith("\n");
  const lines=normalized.split("\n");
  if(hasFinalNewline)lines.pop();
  let depth=0;
  const formatted=lines.map((line,index)=>{
    if(!line.trim())return "";
    const lineTokens=tokensByLine.get(index+1)??[];
    const first=lineTokens[0];
    const firstValue=first?.type==="KEYWORD"?first.value:null;
    if(CLOSERS.has(firstValue))depth=Math.max(0,depth-1);
    const result=" ".repeat(depth*indentSize)+line.trim();
    const opener=lineTokens.find(token=>token.type==="KEYWORD"&&OPENERS.has(token.value));
    if(opener||CLAUSE_OPENERS.has(firstValue))depth++;
    return result;
  }).join("\n");
  return formatted+(hasFinalNewline?"\n":"");
}