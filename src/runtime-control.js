export function throwIfAborted(signal,runtime="ASTRA"){
  if(!signal?.aborted)return;
  const error=new Error(runtime+": execution aborted");
  error.name="AbortError";
  if(signal.reason!==undefined)error.cause=signal.reason;
  throw error;
}

export function observeTask(promise){
  const task=Promise.resolve(promise);
  // A task may be stored before it is awaited; mark rejection as observed while
  // preserving the original rejection for a later await.
  task.catch(()=>{});
  return task;
}
