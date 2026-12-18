import {
  ADP_VERSION,
  createErrorResponse,
  createSuccessResponse,
  parseDebugMessage,
  serializeDebugMessage,
  validateDebugRequest
} from "./debugger-protocol.js";

export class DebugAdapter {
  constructor(session,options={}){
    if(!session||typeof session.getState!=="function")throw new TypeError("A DebugSession is required");
    this.session=session;
    this.sourceFile=options.sourceFile??session.sourceFile??null;
    this.evaluateExpression=options.evaluate??null;
  }
  async request(message){
    const request=typeof message==="string"?parseDebugMessage(message):parseDebugMessage(serializeDebugMessage(message));
    validateDebugRequest(request);
    let response;
    try{response=createSuccessResponse(request.id,await this.dispatch(request.command,request.arguments??{}));}
    catch(error){response=createErrorResponse(request.id,String(error?.code??"DEBUG_REQUEST_FAILED"),String(error?.message??error),error?.data??null);}
    return parseDebugMessage(serializeDebugMessage(response));
  }
  async dispatch(command,args={}){
    switch(command){
      case "initialize":return{protocolVersion:ADP_VERSION,sessionId:this.session.sessionId,sourceFile:this.sourceFile,capabilities:{conditionalBreakpoints:true,variableExpansion:true,evaluate:typeof this.evaluateExpression==="function",stepInto:true,stepOver:true,stepOut:true,vm:true}};
      case "setBreakpoints":{
        const filePath=args.filePath??this.sourceFile;
        if(!filePath)throw new TypeError("setBreakpoints requires filePath");
        return{breakpoints:this.session.setBreakpoints(filePath,args.breakpoints??[])};
      }
      case "removeBreakpoint":{
        if(!this.session.removeBreakpoint(args.id)){const error=new Error("Unknown breakpoint: "+String(args.id));error.code="UNKNOWN_BREAKPOINT";throw error;}
        return{removed:true,breakpoints:this.session.getBreakpoints()};
      }
      case "setBreakpointEnabled":{
        if(!this.session.setBreakpointEnabled(args.id,args.enabled)){const error=new Error("Unknown breakpoint: "+String(args.id));error.code="UNKNOWN_BREAKPOINT";throw error;}
        return{changed:true,breakpoints:this.session.getBreakpoints()};
      }
      case "continue":case "stepInto":case "stepOver":case "stepOut":return{state:this.session.resume(command)};
      case "getState":return{state:this.session.getState()};
      case "expandVariable":return this.session.expandVariable(args.id,{generation:args.generation,offset:args.offset,limit:args.limit});
      case "evaluate":
        if(typeof this.evaluateExpression!=="function")throw new Error("Expression evaluation is not available");
        if(typeof args.expression!=="string"||!args.expression.trim())throw new TypeError("evaluate requires expression");
        return await this.evaluateExpression(args.expression);
      case "terminate":return{state:this.session.terminate(args.exitCode??0)};
      default:{const error=new Error("Unsupported ADP command: "+command);error.code="UNKNOWN_COMMAND";throw error;}
    }
  }
}
