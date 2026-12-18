export function createRandomFunctions(makeNative,number,errorPrefix="random"){
  let state=(Math.floor(Math.random()*0x100000000)>>>0)||0x6d2b79f5;
  const fail=message=>{throw new Error(errorPrefix+": "+message);};
  const integer=value=>{
    const result=number(value);
    if(!Number.isInteger(result))fail("expected integer arguments");
    return result;
  };
  const next=()=>{
    state^=state<<13;state^=state>>>17;state^=state<<5;
    return (state>>>0)/0x100000000;
  };
  const seed=value=>{
    if(typeof value==="number"){
      if(!Number.isSafeInteger(value))fail("seed(number) expects a safe integer");
      state=(value>>>0)||0x6d2b79f5;
    }else if(typeof value==="string"){
      let hash=2166136261;
      for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}
      state=(hash>>>0)||0x6d2b79f5;
    }else fail("seed expects a string or safe integer");
    return null;
  };
  const requireArray=value=>{if(!Array.isArray(value))fail("expected an array");return value;};
  const pick=items=>items[Math.floor(next()*items.length)];
  const shuffleInPlace=items=>{
    for(let i=items.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[items[i],items[j]]=[items[j],items[i]];}
    return items;
  };
  const functions={
    random:[0,0,()=>next()],
    integer:[2,2,args=>{
      const min=integer(args[0]),max=integer(args[1]),span=max-min+1;
      if(max<min||!Number.isSafeInteger(span))fail("integer expects integer min <= max and a safe range");
      return min+Math.floor(next()*span);
    }],
    randint:[2,2,args=>{
      const min=integer(args[0]),max=integer(args[1]),span=max-min+1;
      if(max<min||!Number.isSafeInteger(span))fail("randint expects integer min <= max and a safe range");
      return min+Math.floor(next()*span);
    }],
    uniform:[2,2,args=>{
      const a=number(args[0]),b=number(args[1]);
      return a+(b-a)*next();
    }],
    randrange:[1,3,args=>{
      const start=args.length===1?0:integer(args[0]),stop=integer(args.length===1?args[0]:args[1]),step=args.length===3?integer(args[2]):1;
      if(step===0)fail("randrange step cannot be zero");
      const count=step>0?Math.ceil((stop-start)/step):Math.ceil((start-stop)/(-step));
      if(!Number.isSafeInteger(count)||count<=0)fail("randrange requires a non-empty range");
      return start+step*Math.floor(next()*count);
    }],
    choice:[1,1,args=>{
      const items=requireArray(args[0]);if(!items.length)fail("choice cannot choose from an empty array");
      return pick(items);
    }],
    choices:[1,2,args=>{
      const items=requireArray(args[0]),count=args.length===2?integer(args[1]):1;
      if(count<0||count>50000)fail("choices count must be from 0 to 50000");
      if(count>0&&!items.length)fail("choices cannot choose from an empty array");
      return Array.from({length:count},()=>pick(items));
    }],
    shuffle:[1,1,args=>{const items=requireArray(args[0]);shuffleInPlace(items);return null;}],
    sample:[2,2,args=>{
      const items=requireArray(args[0]),count=integer(args[1]);
      if(count<0||count>items.length)fail("sample size must be between 0 and the array length");
      return shuffleInPlace([...items]).slice(0,count);
    }],
    seed:[1,1,args=>seed(args[0])]
  };
  return Object.fromEntries(Object.entries(functions).map(([name,[min,max,fn]])=>[name,makeNative(name,min,max,fn)]));
}
