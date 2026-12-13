const source=document.querySelector("#source");
const output=document.querySelector("#output");
const runButton=document.querySelector("#run");
const resultState=document.querySelector("#result-state");
const duration=document.querySelector("#duration");
const filename=document.querySelector("#filename");
const lineCount=document.querySelector("#line-count");
const sample='value name := "ASTRA"\nspeak "Hello, " + name\n\nvalue total := 0\nfor n in [1, 2, 3, 4, 5] do\n  total += n\nend\n\nspeak "合計: " + total';
function updateLines(){const count=source.value.split("\n").length;lineCount.textContent=count+" 行";}
function showOutput(lines,isError=false){
  output.replaceChildren();
  if(!lines?.length){const p=document.createElement("p");p.className="placeholder";p.textContent=isError?"エラーが発生しました。":"出力はありません。";output.append(p);return;}
  for(const line of lines){const p=document.createElement("div");p.className=isError?"output-line error":"output-line";p.textContent=String(line);output.append(p);}
}
async function execute(){
  runButton.disabled=true;runButton.textContent="実行中…";resultState.textContent="実行中";duration.textContent="";
  showOutput(["ASTRAプログラムを実行しています…"]);
  try{
    const response=await fetch("/api/run",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source:source.value})});
    const data=await response.json();
    showOutput(data.error?[...(data.output??[]),"エラー: "+data.error]:data.output,data.ok===false);
    resultState.textContent=data.ok?"正常終了":"エラー";
    duration.textContent=(data.durationMs??0)+" ms";
  }catch(error){showOutput(["サーバーとの通信に失敗しました: "+error.message],true);resultState.textContent="通信エラー";}
  finally{runButton.disabled=false;runButton.innerHTML='<span class="play">▶</span> 実行 <kbd>Ctrl ↵</kbd>';}
}
runButton.addEventListener("click",execute);
source.addEventListener("input",updateLines);
document.querySelector("#example").addEventListener("click",()=>{source.value=sample;filename.textContent="example.astra";updateLines();});
document.querySelector("#clear").addEventListener("click",()=>{source.value="";filename.textContent="untitled.astra";updateLines();source.focus();});
document.querySelector("#clear-output").addEventListener("click",()=>{showOutput([]);resultState.textContent="待機中";duration.textContent="";});
document.querySelector("#download").addEventListener("click",()=>{
  const blob=new Blob([source.value],{type:"text/plain;charset=utf-8"});
  const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=filename.textContent.endsWith(".astra")?filename.textContent:"program.astra";a.click();URL.revokeObjectURL(url);
});
document.querySelector("#file").addEventListener("change",async event=>{
  const file=event.target.files?.[0];if(!file)return;
  if(file.size>64*1024){showOutput(["ファイルは64 KB以下にしてください。"],true);return;}
  source.value=(await file.text()).replace(/^\uFEFF/,"");filename.textContent=file.name;updateLines();event.target.value="";
});
source.addEventListener("keydown",event=>{if((event.ctrlKey||event.metaKey)&&event.key==="Enter"){event.preventDefault();execute();}});
updateLines();
