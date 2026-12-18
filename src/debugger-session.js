import { randomUUID } from "node:crypto";
import { validateDebugState } from "./debugger-protocol.js";
import { DebugValueStore } from "./debugger-values.js";

const freeze = value => {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
};
const clonePosition = position => {
  if (!position || typeof position !== "object") return null;
  if (typeof position.filePath !== "string" || !position.filePath.trim()) return null;
  if (!Number.isSafeInteger(position.line) || position.line < 1) return null;
  // Source locations remain useful when a parser/runtime supplies only a line.
  // ADP uses 1-based columns, so a missing or invalid column maps to column 1.
  const column = Number.isSafeInteger(position.column) && position.column >= 1 ? position.column : 1;
  return { filePath: position.filePath, line: position.line, column };
};
const normalizePath = path => {
  const normalized = String(path ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
};
const toError = (error, location) => ({
  name: String(error?.name ?? "Error"),
  message: String(error?.message ?? error),
  location: clonePosition(location)
});

export class DebugSession {
  constructor(options = {}) {
    this.sessionId = options.sessionId ?? randomUUID();
    this.sourceFile = options.sourceFile ?? options.filePath ?? null;
    this.sequence = 0;
    this.generation = 0;
    this.mode = options.initialMode ?? "stepInto";
    if (!["continue", "stepInto", "stepOver", "stepOut"].includes(this.mode)) {
      throw new TypeError(`Unsupported initial debug mode: ${this.mode}`);
    }
    this.targetDepth = null;
    this.targetPosition = null;
    this.lastEvent = null;
    this.lastPosition = null;
    this.suppressedBreakpointLocations = new Map();
    this.breakpoints = new Map();
    this._resumeWaiters = [];
    this.valueStore = new DebugValueStore(options.valueLimits);
    this.state = this._makeState({
      status: "running",
      stopReason: null,
      position: null,
      stack: [],
      error: null,
      exitCode: null
    });
  }

  _breakpointList() {
    return [...this.breakpoints.values()].map(item => ({ ...item }));
  }

  _makeState(patch) {
    const state = {
      protocolVersion: 1,
      sessionId: this.sessionId,
      sequence: this.sequence++,
      generation: this.generation,
      status: patch.status,
      stopReason: patch.stopReason,
      position: patch.position ?? null,
      stack: patch.stack ?? [],
      breakpoints: this._breakpointList(),
      error: patch.error ?? null,
      exitCode: patch.exitCode ?? null
    };
    validateDebugState(state);
    return freeze(state);
  }

  getState() {
    return this.state;
  }

  getBreakpoints() {
    return freeze(this._breakpointList());
  }

  setBreakpoints(filePath, definitions = []) {
    if (typeof filePath !== "string" || !filePath.trim()) throw new TypeError("filePath must be a non-empty string");
    if (!Array.isArray(definitions)) throw new TypeError("breakpoints must be an array");
    const fileKey = normalizePath(filePath);
    const previousById = new Map(this.breakpoints);
    const normalized = definitions.map(definition => {
      if (!Number.isSafeInteger(definition?.line) || definition.line < 1) throw new TypeError("breakpoint line must be a positive integer");
      const column = definition.column ?? null;
      if (column !== null && (!Number.isSafeInteger(column) || column < 1)) throw new TypeError("breakpoint column must be a positive integer or null");
      if (definition.condition !== undefined && definition.condition !== null && typeof definition.condition !== "string") throw new TypeError("breakpoint condition must be a string or null");
      if (definition.enabled !== undefined && typeof definition.enabled !== "boolean") throw new TypeError("breakpoint enabled must be a boolean");
      if (definition.verified !== undefined && typeof definition.verified !== "boolean") throw new TypeError("breakpoint verified must be a boolean");
      const id = definition.id ?? `${filePath}:${definition.line}:${column ?? 0}`;
      if (typeof id !== "string" || !id.trim()) throw new TypeError("breakpoint id must be a non-empty string");
      return { definition, id, column };
    });
    for (const [id, breakpoint] of this.breakpoints) {
      if (normalizePath(breakpoint.filePath) === fileKey) this.breakpoints.delete(id);
    }
    for (const { definition, id, column } of normalized) {
      const previous = previousById.get(id);
      this.breakpoints.set(id, {
        id,
        filePath,
        line: definition.line,
        column,
        condition: definition.condition ?? null,
        enabled: definition.enabled ?? true,
        verified: definition.verified ?? true,
        hitCount: previous?.hitCount ?? 0
      });
    }
    this._refreshBreakpointState();
    return this.getBreakpoints();
  }

  addBreakpoint(definition) {
    if (!definition || typeof definition.filePath !== "string") throw new TypeError("breakpoint filePath is required");
    const existing = this._breakpointList().filter(item => normalizePath(item.filePath) === normalizePath(definition.filePath));
    existing.push(definition);
    return this.setBreakpoints(definition.filePath, existing);
  }

  removeBreakpoint(id) {
    const removed = this.breakpoints.delete(String(id));
    if (removed) this._refreshBreakpointState();
    return removed;
  }

  setBreakpointEnabled(id, enabled) {
    if (typeof enabled !== "boolean") throw new TypeError("enabled must be a boolean");
    const breakpoint = this.breakpoints.get(String(id));
    if (!breakpoint) return false;
    breakpoint.enabled = enabled;
    this._refreshBreakpointState();
    return true;
  }

  _refreshBreakpointState() {
    this.state = this._makeState({
      status: this.state.status,
      stopReason: this.state.stopReason,
      position: this.state.position,
      stack: this.state.stack,
      error: this.state.error,
      exitCode: this.state.exitCode
    });
  }

  resume(command = "continue") {
    if (this.state.status === "terminated") throw new Error("Cannot resume a terminated debug session");
    if (!["continue", "stepInto", "stepOver", "stepOut"].includes(command)) throw new TypeError(`Unsupported resume command: ${command}`);
    this.mode = command;
    // Continuing invalidates variable handles from the previous stopped snapshot immediately.
    this.valueStore.beginSnapshot(this.generation);
    const depth = Number.isSafeInteger(this.lastEvent?.callDepth) ? this.lastEvent.callDepth : 0;
    this.targetDepth = depth;
    this.targetPosition = this.lastPosition ? { ...this.lastPosition } : null;
    this.state = this._makeState({
      status: "running",
      stopReason: null,
      position: this.lastPosition,
      stack: this.state.stack,
      error: null,
      exitCode: null
    });
    const resumedState = this.state;
    for (const resolve of this._resumeWaiters.splice(0)) resolve(resumedState);
    return this.state;
  }

  waitForResume() {
    if (this.state.status !== "paused") return Promise.resolve(this.state);
    return new Promise(resolve => this._resumeWaiters.push(resolve));
  }

  async onExecutionEvent(event, context = {}) {
    if (!event || !Number.isSafeInteger(event.step) || event.step < 0) throw new TypeError("event.step must be a non-negative safe integer");
    if (this.state.status === "terminated" || this.state.status === "paused") return null;
    this.lastEvent = { ...event };
    const position = clonePosition({
      filePath: event.filePath ?? this.sourceFile,
      line: event.line,
      column: event.column
    });
    if (position) this.lastPosition = position;
    const isNextStep = event.step > (this._lastStoppedStep ?? -1);
    const depth = Number.isSafeInteger(event.callDepth) ? event.callDepth : 0;
    let breakpointHit = null;
    const fileKey = normalizePath(event.filePath ?? this.sourceFile);
    const breakpointLocation = fileKey && Number.isSafeInteger(event.line) ? `${fileKey}:${event.line}` : null;

    // Keep a hit suppressed while execution is inside deeper calls. This prevents
    // stepOver/stepInto from immediately re-hitting the call site's line on return.
    for (const [key, suppressed] of this.suppressedBreakpointLocations) {
      if (suppressed.location !== breakpointLocation && depth <= suppressed.depth) {
        this.suppressedBreakpointLocations.delete(key);
      }
    }
    const suppressionKey = breakpointLocation === null ? null : `${breakpointLocation}@${depth}`;
    if (fileKey && Number.isSafeInteger(event.line) && !this.suppressedBreakpointLocations.has(suppressionKey)) {
      for (const breakpoint of this.breakpoints.values()) {
        if (!breakpoint.enabled || normalizePath(breakpoint.filePath) !== fileKey || breakpoint.line !== event.line) continue;
        if (breakpoint.column !== null && event.column !== breakpoint.column) continue;
        let matches = true;
        if (breakpoint.condition) {
          if (typeof context.evaluateCondition === "function") {
            try { matches = Boolean(await context.evaluateCondition(breakpoint.condition, context.runtime ?? context)); }
            catch { matches = true; }
          }
          // Without an evaluator, stop conservatively so the condition is inspectable.
        }
        if (matches) {
          breakpoint.hitCount++;
          breakpointHit = breakpoint;
          this.suppressedBreakpointLocations.set(suppressionKey, { location: breakpointLocation, depth });
          break;
        }
      }
    }
    const movedSource = position
      ? !this.targetPosition ||
        normalizePath(position.filePath) !== normalizePath(this.targetPosition.filePath) ||
        position.line !== this.targetPosition.line
      : false;
    const unknownPosition = !position;
    let shouldPause = false;
    let reason = "step";
    if (breakpointHit) {
      shouldPause = true;
      reason = "breakpoint";
    } else if (this.mode === "stepInto" && isNextStep) {
      shouldPause = depth > this.targetDepth || movedSource || unknownPosition;
    } else if (this.mode === "stepOver" && isNextStep) {
      shouldPause = depth <= this.targetDepth && (movedSource || unknownPosition);
    } else if (this.mode === "stepOut" && isNextStep) {
      shouldPause = depth < this.targetDepth ||
        (this.targetDepth === 0 && depth === 0 && (movedSource || unknownPosition));
    }
    if (!shouldPause) return null;
    return this.pause(reason, event, context);
  }

  pause(reason, event = {}, context = {}) {
    if (!["breakpoint", "step", "error"].includes(reason)) throw new TypeError(`Invalid pause reason: ${reason}`);
    this.generation++;
    this.valueStore.beginSnapshot(this.generation);
    const position = clonePosition({
      filePath: event.filePath ?? this.sourceFile,
      line: event.line,
      column: event.column
    });
    const scopesInput = context.scopes ?? [];
    const scopes = this.valueStore.snapshotScopes(scopesInput);
    let frames;
    if (Array.isArray(context.stack)) {
      frames = context.stack.map((frame, index) => ({
        id: frame.id ?? `g${this.generation}-frame-${index + 1}`,
        name: frame.name ?? `<frame ${index + 1}>`,
        location: clonePosition(frame.location),
        scopes: this.valueStore.snapshotScopes(frame.scopes ?? [])
      }));
    } else {
      const runtimeFrames = Array.isArray(event.callStack) ? event.callStack : [];
      frames = runtimeFrames.map((frame, index) => ({
        id: `g${this.generation}-frame-${index + 1}`,
        name: frame.name ?? "<anonymous>",
        location: clonePosition(frame.location) ?? clonePosition({
          filePath: frame.sourceFile ?? event.filePath ?? this.sourceFile,
          line: frame.callSite?.line ?? frame.declarationLine,
          column: frame.callSite?.column ?? 1
        }),
        scopes: this.valueStore.snapshotScopes(frame.scopes ?? [])
      }));
    }
    if (scopes.length) {
      if (frames.length) frames[frames.length - 1] = { ...frames[frames.length - 1], scopes };
      else frames.push({ id: `g${this.generation}-frame-current`, name: "<current>", location: position, scopes });
    }
    this.lastPosition = position;
    this._lastStoppedStep = Number.isSafeInteger(event.step) ? event.step : this._lastStoppedStep ?? 0;
    this.mode = "paused";
    const error = reason === "error" ? toError(context.error ?? event.error ?? new Error("Runtime error"), position) : null;
    this.state = this._makeState({
      status: "paused",
      stopReason: reason,
      position,
      stack: frames,
      error,
      exitCode: null
    });
    return this.state;
  }

  stopOnError(error, event = {}, context = {}) {
    return this.pause("error", event, { ...context, error });
  }

  expandVariable(id, options = {}) {
    const generation = options.generation;
    if (this.state.status !== "paused" || generation !== this.generation) {
      const error = new Error(`Stale variable snapshot: requested generation ${generation}, current generation ${this.generation}`);
      error.code = "STALE_GENERATION";
      throw error;
    }
    return this.valueStore.expandVariable(id, { ...options, generation });
  }

  terminate(exitCode = 0) {
    if (!Number.isSafeInteger(exitCode)) throw new TypeError("exitCode must be an integer");
    this.mode = "terminated";
    this.state = this._makeState({
      status: "terminated",
      stopReason: "exit",
      position: this.lastPosition,
      stack: this.state.stack,
      error: null,
      exitCode
    });
    for (const resolve of this._resumeWaiters.splice(0)) resolve(this.state);
    return this.state;
  }
}