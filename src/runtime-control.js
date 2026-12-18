export function throwIfAborted(signal,runtime="ASTRA"){
  if(!signal?.aborted)return;
  const error=new Error(runtime+": execution aborted");
  error.name="AbortError";
  if(signal.reason!==undefined)error.cause=signal.reason;
  throw error;
}
