import test from "node:test";
import assert from "node:assert/strict";
import {
  ADP_VERSION,
  DebugProtocolError,
  createErrorResponse,
  createSuccessResponse,
  parseDebugMessage,
  serializeDebugMessage,
  validateDebugState
} from "../src/debugger-protocol.js";
import { DebugValueStore } from "../src/debugger-values.js";
import { DebugSession } from "../src/debugger-session.js";

function validState(overrides = {}) {
  return {
    protocolVersion: ADP_VERSION,
    sessionId: "session-test",
    sequence: 1,
    generation: 0,
    status: "paused",
    stopReason: "step",
    position: { filePath: "C:/work/main.astra", line: 4, column: 2 },
    stack: [],
    breakpoints: [],
    error: null,
    exitCode: null,
    ...overrides
  };
}

test("ADP validates and round-trips requests, stopped events and responses", () => {
  const request = { type: "request", id: 7, command: "stepOver", arguments: {} };
  assert.deepEqual(parseDebugMessage(serializeDebugMessage(request)), request);

  const stopped = { type: "event", event: "stopped", body: validState() };
  assert.deepEqual(parseDebugMessage(serializeDebugMessage(stopped)), stopped);

  const success = createSuccessResponse(7, { accepted: true });
  assert.equal(parseDebugMessage(serializeDebugMessage(success)).success, true);
  const failure = createErrorResponse(7, "STALE_GENERATION", "Snapshot expired", { generation: 2 });
  assert.deepEqual(parseDebugMessage(serializeDebugMessage(failure)), failure);
});

test("ADP rejects invalid state invariants and malformed JSON", () => {
  assert.throws(() => validateDebugState(validState({ status: "running", stopReason: "step" })), DebugProtocolError);
  assert.throws(() => validateDebugState(validState({ protocolVersion: 2 })), error => error.code === "UNSUPPORTED_VERSION");
  assert.throws(() => validateDebugState(validState({ stopReason: "error" })), /Error stop requires error details/);
  assert.throws(() => parseDebugMessage("{"), error => error.code === "INVALID_JSON");
  assert.throws(() => parseDebugMessage(JSON.stringify({ type: "request", id: 1, command: "shell" })), error => error.code === "UNKNOWN_COMMAND");
});

test("ADP rejects non-serializable message payloads", () => {
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => serializeDebugMessage({ type: "response", id: 1, success: true, result: cyclic }), error => error.code === "SERIALIZATION_FAILED");
});

test("variable snapshots expand nested arrays and maps without invoking getters", () => {
  let getterCalls = 0;
  const root = {
    label: "a long value that should remain bounded",
    nested: { enabled: true, items: [1, 2, 3] },
    get dangerous() { getterCalls++; return "should not execute"; }
  };
  const store = new DebugValueStore({ maxStringLength: 18, maxDepth: 4 });
  store.beginSnapshot(3);
  const variable = store.snapshotVariable("root", root);
  assert.equal(variable.hasChildren, true);
  const expanded = store.expandVariable(variable.id, { generation: 3 });
  assert.deepEqual(expanded.children.map(item => item.name), ["label", "nested", "dangerous"]);
  assert.match(expanded.children[0].valuePreview, /…/);
  const nested = expanded.children.find(item => item.name === "nested");
  const nestedChildren = store.expandVariable(nested.id, { generation: 3 });
  assert.deepEqual(nestedChildren.children.map(item => item.name), ["enabled", "items"]);
  assert.equal(getterCalls, 0);
});

test("variable snapshots represent circular references and enforce limits", () => {
  const cyclic = { name: "cycle" };
  cyclic.self = cyclic;
  const store = new DebugValueStore({ maxDepth: 2, maxChildren: 8, maxStringLength: 8 });
  store.beginSnapshot(1);
  const root = store.snapshotVariable("cyclic", cyclic);
  const children = store.expandVariable(root.id, { generation: 1 });
  const self = children.children.find(item => item.name === "self");
  assert.equal(self.type, "reference");
  assert.match(self.valuePreview, /Circular/);

  const many = store.snapshotVariable("many", [1, 2, 3, 4]);
  const firstPage = store.expandVariable(many.id, { generation: 1, limit: 2 });
  assert.equal(firstPage.children.length, 2);
  assert.equal(firstPage.totalChildCount, 4);
  assert.equal(firstPage.hasMore, true);
  assert.equal(firstPage.truncated, false);
  const secondPage = store.expandVariable(many.id, { generation: 1, offset: 2, limit: 2 });
  assert.deepEqual(secondPage.children.map(item => item.valuePreview), ["3", "4"]);

  const cappedStore = new DebugValueStore({ maxChildren: 2 });
  cappedStore.beginSnapshot(1);
  const capped = cappedStore.snapshotVariable("large", [1, 2, 3, 4]);
  const cappedPage = cappedStore.expandVariable(capped.id, { generation: 1 });
  assert.equal(cappedPage.children.length, 2);
  assert.equal(cappedPage.truncated, true);
  assert.equal(cappedPage.hasMore, false);

  const depthStore = new DebugValueStore({ maxDepth: 1 });
  depthStore.beginSnapshot(2);
  const depthRoot = depthStore.snapshotVariable("deep", { child: { grandchild: true } });
  const depthChild = depthStore.expandVariable(depthRoot.id, { generation: 2 }).children[0];
  const limited = depthStore.expandVariable(depthChild.id, { generation: 2 });
  assert.equal(limited.children.length, 0);
  assert.equal(limited.totalChildCount, 1);
  assert.equal(limited.truncated, true);
});

test("variable expansion reads the immutable value captured at pause time", () => {
  const live = { nested: { score: 1 } };
  const store = new DebugValueStore();
  store.beginSnapshot(7);
  const root = store.snapshotVariable("live", live);
  live.nested.score = 99;
  const nested = store.expandVariable(root.id, { generation: 7 }).children[0];
  const score = store.expandVariable(nested.id, { generation: 7 }).children[0];
  assert.equal(score.valuePreview, "1");
});

test("variable expansion rejects stale generations and unknown handles", () => {
  const store = new DebugValueStore();
  store.beginSnapshot(4);
  const node = store.snapshotVariable("list", [1]);
  assert.throws(() => store.expandVariable(node.id, { generation: 3 }), error => error.code === "STALE_GENERATION");
  assert.throws(() => store.expandVariable("missing", { generation: 4 }), error => error.code === "UNKNOWN_VARIABLE");
});

test("debug sessions manage breakpoints and publish immutable stop snapshots", async () => {
  const session = new DebugSession({ sessionId: "session-one", sourceFile: "C:/work/main.astra", initialMode: "continue" });
  session.setBreakpoints("C:/work/main.astra", [{ id: "bp-1", line: 5, condition: "score > 2" }]);
  assert.equal(session.getBreakpoints()[0].enabled, true);
  assert.equal(session.setBreakpointEnabled("bp-1", false), true);

  const ignored = await session.onExecutionEvent({ step: 1, line: 5, column: 1, callDepth: 0 });
  assert.equal(ignored, null, "disabled breakpoint does not stop");
  session.setBreakpointEnabled("bp-1", true);

  const scope = new Map([["score", 3], ["user", { name: "ASTRA" }]]);
  const stopped = await session.onExecutionEvent(
    { step: 2, filePath: "C:/work/main.astra", line: 5, column: 1, callDepth: 0 },
    { scopes: [scope], evaluateCondition: async expression => expression === "score > 2" }
  );
  assert.equal(stopped.stopReason, "breakpoint");
  assert.equal(stopped.generation, 1);
  assert.equal(stopped.breakpoints[0].hitCount, 1);
  assert.equal(Object.isFrozen(stopped), true);
  assert.equal(Object.isFrozen(stopped.stack[0].scopes[0].variables), true);

  const user = stopped.stack[0].scopes[0].variables.find(variable => variable.name === "user");
  const expanded = session.expandVariable(user.id, { generation: stopped.generation });
  assert.equal(expanded.children[0].name, "name");

  session.resume("continue");
  const next = await session.onExecutionEvent({ step: 3, line: 6, column: 1, callDepth: 0 }, { scopes: [scope] });
  assert.equal(next, null);
  const newStop = session.pause("step", { step: 4, line: 7, column: 1 }, { scopes: [scope] });
  assert.equal(newStop.generation, 2);
  assert.throws(() => session.expandVariable(user.id, { generation: 1 }), error => error.code === "STALE_GENERATION");
  assert.equal(session.removeBreakpoint("bp-1"), true);
  assert.equal(session.getBreakpoints().length, 0);
});

test("conditional breakpoints do not stop when their expression is false", async () => {
  const session = new DebugSession({ sourceFile: "main.astra", initialMode: "continue" });
  session.setBreakpoints("main.astra", [{ id: "conditional", line: 2, condition: "ready" }]);
  const result = await session.onExecutionEvent(
    { step: 1, filePath: "main.astra", line: 2, column: 1, callDepth: 0 },
    { evaluateCondition: async () => false }
  );
  assert.equal(result, null);
  assert.equal(session.getBreakpoints()[0].hitCount, 0);
});

test("debug sessions support step over/out and error/exit states", async () => {
  const session = new DebugSession({ sourceFile: "main.astra" });
  const first = await session.onExecutionEvent({ step: 1, line: 1, column: 1, callDepth: 0 });
  assert.equal(first.stopReason, "step");

  session.resume("stepOver");
  assert.equal(await session.onExecutionEvent({ step: 2, line: 2, column: 1, callDepth: 1 }), null);
  const over = await session.onExecutionEvent({ step: 3, line: 3, column: 1, callDepth: 0 });
  assert.equal(over.stopReason, "step");

  session.resume("stepOut");
  const out = await session.onExecutionEvent({ step: 4, line: 4, column: 1, callDepth: 0 });
  assert.equal(out.stopReason, "step");

  session.resume("stepOut");
  assert.equal(await session.onExecutionEvent({ step: 5, line: 5, column: 1, callDepth: 1 }), null);
  const nestedOut = await session.onExecutionEvent({ step: 6, line: 6, column: 1, callDepth: 0 });
  assert.equal(nestedOut.stopReason, "step");

  const errorState = session.stopOnError(new TypeError("bad value"), { step: 5, line: 8, column: 3 }, {});
  assert.equal(errorState.stopReason, "error");
  assert.equal(errorState.error.name, "TypeError");
  const exitState = session.terminate(1);
  assert.equal(exitState.stopReason, "exit");
  assert.equal(exitState.status, "terminated");
  assert.equal(exitState.exitCode, 1);
  assert.throws(() => session.resume("continue"), /terminated/);
});