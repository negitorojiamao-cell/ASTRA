import test from "node:test";
import assert from "node:assert/strict";
import { Lexer } from "../src/lexer.js";
import { Parser } from "../src/parser.js";
import { Interpreter } from "../src/interpreter.js";
import { BytecodeCompiler, VirtualMachine } from "../src/bytecode.js";
import { DebugSession } from "../src/debugger-session.js";

const FILE = "C:/astra-tests/runtime-debug.astra";
const parse = source => new Parser(new Lexer(source).scan()).parse();

function createRuntime(kind, source, options = {}) {
  const session = options.session ?? new DebugSession({
    sourceFile: FILE,
    initialMode: options.initialMode ?? "continue"
  });
  const ast = parse(source);
  if (kind === "interpreter") {
    const runtime = new Interpreter(() => {}, { sourceFile: FILE, debuggerSession: session });
    return { session, runtime, execute: () => runtime.run(ast) };
  }
  const code = new BytecodeCompiler({ filePath: FILE }).compile(ast);
  assert.ok(code.some(instruction => instruction.source?.filePath === FILE), "compiler must preserve the source file path");
  const runtime = new VirtualMachine(() => {}, { sourceFile: FILE, debuggerSession: session });
  return { session, runtime, execute: () => runtime.runAsync(code) };
}

async function waitForPause(session, label = "debugger stop") {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const state = session.getState();
    if (state.status === "paused") return state;
    if (state.status === "terminated") throw new Error(`${label}: session terminated before pausing`);
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error(`Timed out waiting for ${label}; state=${JSON.stringify(session.getState())}`);
}

async function waitForCompletion(promise, session, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} did not complete; state=${JSON.stringify(session.getState())}; waiters=${session._resumeWaiters?.length ?? "?"}`)), 1500);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function variablesInFrame(frame) {
  return frame.scopes.flatMap(scope => scope.variables);
}

for (const kind of ["interpreter", "vm"]) {
  test(`${kind}: breakpoint hit, disable, remove and re-enable share ADP state`, async () => {
    const source = "value count := 1\nspeak count\ncount += 1\nspeak count";
    const disabled = createRuntime(kind, source);
    disabled.session.setBreakpoints(FILE, [{ id: "disabled", line: 2, enabled: false }]);
    await disabled.execute();
    assert.equal(disabled.session.getState().status, "terminated");
    assert.equal(disabled.session.getState().stopReason, "exit");

    const removed = createRuntime(kind, source);
    removed.session.setBreakpoints(FILE, [{ id: "removed", line: 2 }]);
    assert.equal(removed.session.removeBreakpoint("removed"), true);
    await removed.execute();
    assert.equal(removed.session.getState().status, "terminated");

    const active = createRuntime(kind, source);
    active.session.setBreakpoints(FILE, [{ id: "active", line: 2, enabled: false }]);
    assert.equal(active.session.setBreakpointEnabled("active", true), true);
    const completion = active.execute();
    const stopped = await waitForPause(active.session, "breakpoint");
    assert.equal(stopped.stopReason, "breakpoint");
    assert.equal(stopped.position.filePath, FILE);
    assert.equal(stopped.position.line, 2);
    assert.ok(stopped.position.column >= 1, "ADP source columns must be 1-based");
    assert.equal(stopped.breakpoints.find(item => item.id === "active").hitCount, 1);
    assert.equal(Object.isFrozen(stopped), true);
    active.session.resume("continue");
    await completion;
    assert.equal(active.runtime.getDebugState().status, "terminated");
  });

  test(`${kind}: stepInto, stepOver and stepOut control execution depth`, async () => {
    const source = [
      "fn leaf()",
      "  value x := 1",
      "  x += 1",
      "  return x",
      "end",
      "fn outer()",
      "  value result := leaf()",
      "  return result",
      "end",
      "value answer := outer()",
      "speak answer"
    ].join("\n");

    const stepIntoRun = createRuntime(kind, source);
    stepIntoRun.session.setBreakpoints(FILE, [{ id: "outer-call", line: 7 }]);
    const stepIntoCompletion = stepIntoRun.execute();
    let state = await waitForPause(stepIntoRun.session, "outer call breakpoint");
    assert.equal(state.stopReason, "breakpoint");
    const initialDepth = state.stack.length;

    stepIntoRun.session.resume("stepInto");
    state = await waitForPause(stepIntoRun.session, "stepInto");
    assert.equal(state.position?.line, 2, "stepInto must stop in the called function");
    assert.ok(state.stack.some(frame => frame.name === "leaf"));
    assert.ok(state.stack.length > initialDepth);
    stepIntoRun.session.removeBreakpoint("outer-call");
    stepIntoRun.session.resume("continue");
    await waitForCompletion(stepIntoCompletion, stepIntoRun.session, "stepInto completion");

    const stepOverRun = createRuntime(kind, source);
    stepOverRun.session.setBreakpoints(FILE, [{ id: "outer-call", line: 7 }]);
    const stepOverCompletion = stepOverRun.execute();
    const beforeOver = await waitForPause(stepOverRun.session, "stepOver setup");
    stepOverRun.session.resume("stepOver");
    const afterOver = await waitForPause(stepOverRun.session, "stepOver");
    assert.equal(afterOver.stopReason, "step", "stepOver must not stop again on the call-site breakpoint");
    assert.ok(afterOver.stack.length <= beforeOver.stack.length, "stepOver must not enter the callee frame");
    assert.equal(afterOver.position?.line, 8, "stepOver must pause on the next source line after the call");
    stepOverRun.session.removeBreakpoint("outer-call");
    stepOverRun.session.resume("continue");
    await waitForCompletion(stepOverCompletion, stepOverRun.session, "stepOver completion");

    const stepOutRun = createRuntime(kind, source);
    stepOutRun.session.setBreakpoints(FILE, [{ id: "leaf-body", line: 2 }]);
    const stepOutCompletion = stepOutRun.execute();
    const insideLeaf = await waitForPause(stepOutRun.session, "leaf breakpoint");
    assert.ok(insideLeaf.stack.some(frame => frame.name === "leaf"));
    stepOutRun.session.resume("stepOut");
    const outsideLeaf = await waitForPause(stepOutRun.session, "stepOut");
    assert.equal(outsideLeaf.stopReason, "step");
    assert.equal(outsideLeaf.stack.some(frame => frame.name === "leaf"), false);
    stepOutRun.session.removeBreakpoint("leaf-body");
    stepOutRun.session.resume("continue");
    await waitForCompletion(stepOutCompletion, stepOutRun.session, "stepOut completion");
  });

  test(`${kind}: recursive calls expose independent stack frames and local variables`, async () => {
    const source = [
      "fn descend(n: number)",
      "  value marker := [n]",
      "  if n <= 0 then",
      "    speak marker",
      "  else",
      "    descend(n - 1)",
      "  end",
      "end",
      "descend(2)"
    ].join("\n");
    const run = createRuntime(kind, source);
    run.session.setBreakpoints(FILE, [{ id: "deepest", line: 4 }]);
    const completion = run.execute();
    const state = await waitForPause(run.session, "recursive breakpoint");
    const frames = state.stack.filter(frame => frame.name === "descend");
    assert.equal(frames.length, 3);
    const locals = variablesInFrame(frames[frames.length - 1]);
    assert.equal(locals.find(variable => variable.name === "n").valuePreview, "0");
    const marker = locals.find(variable => variable.name === "marker");
    assert.equal(marker.hasChildren, true);
    run.session.resume("continue");
    await completion;
  });

  test(`${kind}: variable expansion preserves nested and circular values at stop time`, async () => {
    const source = [
      "value node := [null]",
      "node[0] = node",
      "speak node"
    ].join("\n");
    const run = createRuntime(kind, source);
    run.session.setBreakpoints(FILE, [{ id: "inspect", line: 3 }]);
    const completion = run.execute();
    const state = await waitForPause(run.session, "variable inspection breakpoint");
    const rootVariable = state.stack.flatMap(frame => variablesInFrame(frame)).find(variable => variable.name === "node");
    assert.ok(rootVariable);
    assert.equal(rootVariable.hasChildren, true);
    const first = run.session.expandVariable(rootVariable.id, { generation: state.generation });
    assert.equal(first.children.length, 1);
    assert.equal(first.children[0].type, "reference");
    assert.match(first.children[0].valuePreview, /Circular/);
    run.session.resume("continue");
    await completion;
  });

  test(`${kind}: unhandled exceptions snapshot stack and locals before frame unwind`, async () => {
    const source = [
      "fn crash()",
      "  value detail := [42]",
      "  throw \"boom\"",
      "end",
      "crash()"
    ].join("\n");
    const run = createRuntime(kind, source);
    const completion = run.execute();
    const state = await waitForPause(run.session, "exception stop");
    assert.equal(state.stopReason, "error");
    assert.ok(state.position.column >= 1, "exception snapshots must retain a valid source column");
    assert.match(state.error.message, /boom/);
    assert.ok(state.stack.some(frame => frame.name === "crash"));
    const crashFrame = state.stack.find(frame => frame.name === "crash");
    const detail = variablesInFrame(crashFrame).find(variable => variable.name === "detail");
    assert.ok(detail, "local variable must survive the exception unwind snapshot");
    assert.equal(run.runtime.getDebugState().generation, state.generation);
    run.session.resume("continue");
    await assert.rejects(completion, /boom/);
  });

  test(`${kind}: successful runtime completion publishes exit state and code`, async () => {
    const run = createRuntime(kind, "value answer := 40 + 2\nspeak answer");
    const result = await run.execute();
    const state = kind === "vm" ? result.debugState : run.runtime.getDebugState();
    assert.equal(state.status, "terminated");
    assert.equal(state.stopReason, "exit");
    assert.equal(state.exitCode, 0);
    assert.equal(state.position.filePath, FILE);
  });
}
