/**
 * ASTRA Debug Protocol (ADP) v1.
 * JSON-lines envelopes are deliberately independent of the CLI's human output.
 */

export const ADP_VERSION = 1;

export const ADP_COMMANDS = Object.freeze([
  "initialize", "setBreakpoints", "removeBreakpoint", "setBreakpointEnabled",
  "continue", "stepInto", "stepOver", "stepOut", "getState",
  "expandVariable", "evaluate", "terminate"
]);

export const ADP_EVENTS = Object.freeze([
  "initialized", "stopped", "continued", "breakpointsChanged",
  "exited", "output", "protocolError"
]);

const STOP_REASONS = new Set(["breakpoint", "step", "error", "exit"]);
const STATUSES = new Set(["running", "paused", "terminated"]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isNonEmptyString = value => typeof value === "string" && value.trim().length > 0;
const isIntegerAtLeast = (value, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;

export class DebugProtocolError extends Error {
  constructor(message, code = "INVALID_MESSAGE", data = null) {
    super(message);
    this.name = "DebugProtocolError";
    this.code = code;
    this.data = data;
  }
}

function fail(message, path, code = "INVALID_MESSAGE") {
  throw new DebugProtocolError(`${message}${path ? ` at ${path}` : ""}`, code, path ?? null);
}

function requireRecord(value, path) {
  if (!isRecord(value)) fail("Expected an object", path);
}

function validatePosition(value, path) {
  if (value === null) return;
  requireRecord(value, path);
  if (!isNonEmptyString(value.filePath)) fail("filePath must be a non-empty string", `${path}.filePath`);
  if (!isIntegerAtLeast(value.line, 1)) fail("line must be a positive integer", `${path}.line`);
  if (!isIntegerAtLeast(value.column, 1)) fail("column must be a positive integer", `${path}.column`);
}

function validateVariable(value, path) {
  requireRecord(value, path);
  for (const key of ["id", "name", "type", "valuePreview"]) {
    if (typeof value[key] !== "string" || (key !== "valuePreview" && !isNonEmptyString(value[key]))) {
      fail(`${key} must be a string`, `${path}.${key}`);
    }
  }
  if (typeof value.hasChildren !== "boolean") fail("hasChildren must be a boolean", `${path}.hasChildren`);
  if (value.childCount !== null && !isIntegerAtLeast(value.childCount)) {
    fail("childCount must be a non-negative integer or null", `${path}.childCount`);
  }
}

function validateScope(value, path) {
  requireRecord(value, path);
  if (!isNonEmptyString(value.id)) fail("id must be a non-empty string", `${path}.id`);
  if (!isNonEmptyString(value.name)) fail("name must be a non-empty string", `${path}.name`);
  if (!Array.isArray(value.variables)) fail("variables must be an array", `${path}.variables`);
  value.variables.forEach((variable, index) => validateVariable(variable, `${path}.variables[${index}]`));
}

function validateFrame(value, path) {
  requireRecord(value, path);
  if (!isNonEmptyString(value.id)) fail("id must be a non-empty string", `${path}.id`);
  if (!isNonEmptyString(value.name)) fail("name must be a non-empty string", `${path}.name`);
  validatePosition(value.location, `${path}.location`);
  if (!Array.isArray(value.scopes)) fail("scopes must be an array", `${path}.scopes`);
  value.scopes.forEach((scope, index) => validateScope(scope, `${path}.scopes[${index}]`));
}

function validateBreakpoint(value, path) {
  requireRecord(value, path);
  if (!isNonEmptyString(value.id)) fail("id must be a non-empty string", `${path}.id`);
  if (!isNonEmptyString(value.filePath)) fail("filePath must be a non-empty string", `${path}.filePath`);
  if (!isIntegerAtLeast(value.line, 1)) fail("line must be a positive integer", `${path}.line`);
  if (value.column !== null && !isIntegerAtLeast(value.column, 1)) {
    fail("column must be a positive integer or null", `${path}.column`);
  }
  if (value.condition !== null && typeof value.condition !== "string") fail("condition must be a string or null", `${path}.condition`);
  for (const key of ["enabled", "verified"]) {
    if (typeof value[key] !== "boolean") fail(`${key} must be a boolean`, `${path}.${key}`);
  }
  if (!isIntegerAtLeast(value.hitCount)) fail("hitCount must be a non-negative integer", `${path}.hitCount`);
}

function validateError(value, path) {
  if (value === null) return;
  requireRecord(value, path);
  if (!isNonEmptyString(value.name)) fail("name must be a non-empty string", `${path}.name`);
  if (typeof value.message !== "string") fail("message must be a string", `${path}.message`);
  validatePosition(value.location, `${path}.location`);
}

export function validateDebugState(state) {
  requireRecord(state, "state");
  if (state.protocolVersion !== ADP_VERSION) fail(`Unsupported protocolVersion (expected ${ADP_VERSION})`, "state.protocolVersion", "UNSUPPORTED_VERSION");
  if (!isNonEmptyString(state.sessionId)) fail("sessionId must be a non-empty string", "state.sessionId");
  if (!isIntegerAtLeast(state.sequence)) fail("sequence must be a non-negative integer", "state.sequence");
  if (!isIntegerAtLeast(state.generation)) fail("generation must be a non-negative integer", "state.generation");
  if (!STATUSES.has(state.status)) fail("Unknown status", "state.status");
  if (state.stopReason !== null && !STOP_REASONS.has(state.stopReason)) fail("Unknown stopReason", "state.stopReason");
  if (state.status === "paused" && !["breakpoint", "step", "error"].includes(state.stopReason)) {
    fail("Paused state requires breakpoint, step, or error stopReason", "state.stopReason");
  }
  if (state.status === "running" && state.stopReason !== null) fail("Running state must not have a stopReason", "state.stopReason");
  if (state.status === "terminated" && state.stopReason !== "exit") fail("Terminated state requires exit stopReason", "state.stopReason");
  validatePosition(state.position, "state.position");
  if (!Array.isArray(state.stack)) fail("stack must be an array", "state.stack");
  state.stack.forEach((frame, index) => validateFrame(frame, `state.stack[${index}]`));
  if (!Array.isArray(state.breakpoints)) fail("breakpoints must be an array", "state.breakpoints");
  state.breakpoints.forEach((breakpoint, index) => validateBreakpoint(breakpoint, `state.breakpoints[${index}]`));
  validateError(state.error, "state.error");
  if (state.stopReason === "error" && state.error === null) fail("Error stop requires error details", "state.error");
  if (state.stopReason !== "error" && state.error !== null) fail("Only error stops may contain error details", "state.error");
  if (state.exitCode !== null && !Number.isSafeInteger(state.exitCode)) fail("exitCode must be an integer or null", "state.exitCode");
  if (state.status !== "terminated" && state.exitCode !== null) fail("exitCode is only valid for terminated states", "state.exitCode");
  return state;
}

export function validateDebugRequest(message) {
  requireRecord(message, "message");
  if (message.type !== "request") fail("Expected request envelope", "message.type");
  if (!(typeof message.id === "string" && message.id.length > 0) && !isIntegerAtLeast(message.id)) {
    fail("id must be a non-empty string or non-negative integer", "message.id");
  }
  if (!ADP_COMMANDS.includes(message.command)) fail("Unknown command", "message.command", "UNKNOWN_COMMAND");
  if (message.arguments !== undefined) requireRecord(message.arguments, "message.arguments");
  return message;
}

export function validateDebugMessage(message) {
  requireRecord(message, "message");
  if (message.type === "request") return validateDebugRequest(message);
  if (message.type === "response") {
    if (!(typeof message.id === "string" && message.id.length > 0) && !isIntegerAtLeast(message.id)) {
      fail("id must be a non-empty string or non-negative integer", "message.id");
    }
    if (typeof message.success !== "boolean") fail("success must be a boolean", "message.success");
    if (message.success) {
      if (message.error !== undefined) fail("Successful response cannot contain error", "message.error");
    } else {
      requireRecord(message.error, "message.error");
      if (!isNonEmptyString(message.error.code)) fail("error.code must be a non-empty string", "message.error.code");
      if (typeof message.error.message !== "string") fail("error.message must be a string", "message.error.message");
    }
    return message;
  }
  if (message.type === "event") {
    if (!ADP_EVENTS.includes(message.event)) fail("Unknown event", "message.event", "UNKNOWN_EVENT");
    requireRecord(message.body, "message.body");
    if (message.event === "stopped") validateDebugState(message.body);
    if (message.event === "breakpointsChanged") {
      if (!Array.isArray(message.body.breakpoints)) fail("breakpoints must be an array", "message.body.breakpoints");
      message.body.breakpoints.forEach((breakpoint, index) => validateBreakpoint(breakpoint, `message.body.breakpoints[${index}]`));
    }
    return message;
  }
  fail("Unknown message type", "message.type");
}

export function serializeDebugMessage(message) {
  validateDebugMessage(message);
  try {
    return JSON.stringify(message);
  } catch (error) {
    throw new DebugProtocolError(`Message is not JSON-serializable: ${error.message}`, "SERIALIZATION_FAILED");
  }
}

export function parseDebugMessage(line) {
  if (typeof line !== "string" || line.trim().length === 0) {
    throw new DebugProtocolError("Input must be a non-empty JSON line", "EMPTY_MESSAGE");
  }
  let message;
  try {
    message = JSON.parse(line);
  } catch (error) {
    throw new DebugProtocolError(`Invalid JSON: ${error.message}`, "INVALID_JSON");
  }
  return validateDebugMessage(message);
}

export function createSuccessResponse(id, result = undefined) {
  const response = { type: "response", id, success: true };
  if (result !== undefined) response.result = result;
  return response;
}

export function createErrorResponse(id, code, message, data = null) {
  if (!isNonEmptyString(code)) throw new TypeError("Error response code must be a non-empty string");
  if (typeof message !== "string") throw new TypeError("Error response message must be a string");
  return { type: "response", id, success: false, error: { code, message, data } };
}