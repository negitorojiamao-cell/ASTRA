/** Safe, bounded snapshots of live ASTRA/JavaScript values for ADP. */

const DEFAULT_LIMITS = Object.freeze({
  maxDepth: 5,
  maxChildren: 100,
  maxStringLength: 240,
  maxNodes: 5000
});

const isObjectLike = value => value !== null && (typeof value === "object" || typeof value === "function");
const freeze = value => {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
};
const safeCall = (callback, fallback) => {
  try { return callback(); } catch { return fallback; }
};

function validateLimit(name, value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new TypeError(`${name} must be a positive safe integer`);
}

export class DebugValueStore {
  constructor(options = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...options };
    for (const key of Object.keys(DEFAULT_LIMITS)) validateLimit(key, this.limits[key]);
    this.generation = 0;
    this.counter = 0;
    this.nodes = new Map();
  }

  beginSnapshot(generation) {
    if (!Number.isSafeInteger(generation) || generation < 0) throw new TypeError("generation must be a non-negative safe integer");
    this.generation = generation;
    this.counter = 0;
    this.nodes.clear();
  }

  typeOf(value) {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    if (value instanceof Map) return "map";
    if (typeof value === "string") return "string";
    if (typeof value === "number") return "number";
    if (typeof value === "boolean") return "boolean";
    if (typeof value === "bigint") return "bigint";
    if (typeof value === "undefined") return "undefined";
    if (typeof value === "symbol") return "symbol";
    if (typeof value === "function") return "function";
    if (value?.kind === "bytecode-instance" || value?.kind === "instance") return value.klass?.name ?? "instance";
    if (value?.kind === "bytecode-class" || value?.kind === "class") return "class";
    if (value?.kind?.includes("task")) return "task";
    if (value instanceof Date) return "Date";
    if (value instanceof Error) return value.name || "Error";
    return "object";
  }

  preview(value) {
    const limit = this.limits.maxStringLength;
    let text;
    if (typeof value === "string") text = JSON.stringify(value);
    else if (typeof value === "undefined") text = "undefined";
    else if (typeof value === "bigint") text = `${value}n`;
    else if (typeof value === "symbol") text = value.toString();
    else if (typeof value === "function") text = `<function ${value.name || "anonymous"}>`;
    else if (value === null || ["number", "boolean"].includes(typeof value)) text = String(value);
    else if (Array.isArray(value)) text = `Array(${value.length})`;
    else if (value instanceof Map) text = `Map(${value.size})`;
    else if (value?.kind === "bytecode-instance" || value?.kind === "instance") text = `<instance ${value.klass?.name ?? "unknown"}>`;
    else if (value?.kind === "bytecode-class" || value?.kind === "class") text = `<class ${value.name ?? "unknown"}>`;
    else if (value?.kind?.includes("task")) text = "<task>";
    else if (value instanceof Date) text = safeCall(() => value.toISOString(), "<invalid Date>");
    else if (value instanceof Error) text = `${value.name}: ${value.message}`;
    else text = "Object";
    const chars = Array.from(text);
    return chars.length > limit ? `${chars.slice(0, limit).join("")}…` : text;
  }

  childEntries(value, limit = this.limits.maxChildren) {
    if (Array.isArray(value)) {
      const items = [];
      for (let index = 0; index < Math.min(value.length, limit); index++) items.push([`[${index}]`, value[index]]);
      return { items, total: value.length };
    }
    if (value instanceof Map) {
      const items = [];
      let index = 0;
      for (const [key, item] of value) {
        if (index >= limit) break;
        items.push([`[${this.preview(key)}]`, item]);
        index++;
      }
      return { items, total: value.size };
    }
    if (!isObjectLike(value) || value instanceof Date || value instanceof Error) {
      if (value instanceof Error) {
        const entries = safeCall(() => Object.keys(value), []);
        const items = [];
        for (const key of entries.slice(0, limit)) {
          const descriptor = safeCall(() => Object.getOwnPropertyDescriptor(value, key), null);
          if (descriptor && "value" in descriptor) items.push([key, descriptor.value]);
        }
        return { items, total: entries.length };
      }
      return { items: [], total: 0 };
    }

    // ASTRA instances keep fields in a Map rather than own enumerable properties.
    if ((value.kind === "bytecode-instance" || value.kind === "instance") && value.fields instanceof Map) {
      const items = [];
      let index = 0;
      for (const [key, item] of value.fields) {
        if (index >= limit) break;
        items.push([String(key), item]);
        index++;
      }
      return { items, total: value.fields.size };
    }

    const keys = safeCall(() => Object.keys(value), []);
    const items = [];
    for (const key of keys.slice(0, limit)) {
      const descriptor = safeCall(() => Object.getOwnPropertyDescriptor(value, key), null);
      // Never invoke getters while inspecting a paused program.
      if (descriptor && "value" in descriptor) items.push([key, descriptor.value]);
      else if (descriptor?.get) items.push([key, "<getter not evaluated>"]);
    }
    return { items, total: keys.length };
  }

  snapshotVariable(name, value, options = {}) {
    const depth = options.depth ?? 0;
    const ancestors = options.ancestors ?? [];
    const id = `g${this.generation}-v${++this.counter}`;

    if (isObjectLike(value)) {
      const ancestor = [...ancestors].reverse().find(item => item.value === value);
      if (ancestor) {
        return freeze({ id, name: String(name), type: "reference", valuePreview: `[Circular → ${ancestor.id}]`, hasChildren: false, childCount: 0 });
      }
    }

    const childInfo = isObjectLike(value) ? this.childEntries(value, 0) : { total: 0, items: [] };
    const total = childInfo.total;
    const depthLimited = depth >= this.limits.maxDepth && total > 0;
    const nodeLimited = this.nodes.size >= this.limits.maxNodes;
    let valuePreview = this.preview(value);
    if (depthLimited) valuePreview += " (depth limit)";
    if (nodeLimited) valuePreview += " (node limit)";

    const hasChildren = total > 0 && !depthLimited && !nodeLimited;
    const variable = freeze({
      id,
      name: String(name),
      type: this.typeOf(value),
      valuePreview,
      hasChildren,
      childCount: total
    });

    if (!nodeLimited) {
      this.nodes.set(id, {
        id,
        value,
        depth,
        ancestors: [...ancestors],
        name: String(name),
        expandable: hasChildren,
        totalChildCount: total,
        truncated: total > this.limits.maxChildren || depthLimited || nodeLimited
      });
    }
    return variable;
  }

  snapshotScope(scope, options = {}) {
    const values = scope instanceof Map ? scope : scope?.values;
    if (!(values instanceof Map)) throw new TypeError("scope must be a Map or expose a Map as .values");
    const variables = [];
    for (const [name, value] of values) {
      variables.push(this.snapshotVariable(name, value));
    }
    return freeze({
      id: options.id ?? `g${this.generation}-scope-${this.nodes.size + 1}`,
      name: options.name ?? "Local",
      variables
    });
  }

  snapshotScopes(scopes = []) {
    if (!Array.isArray(scopes)) throw new TypeError("scopes must be an array");
    return freeze(scopes.map((scope, index) => {
      if (scope && scope.scope) return this.snapshotScope(scope.scope, { id: scope.id, name: scope.name });
      return this.snapshotScope(scope, { id: scope?.id, name: scope?.name ?? (index === scopes.length - 1 ? "Local" : `Scope ${index + 1}`) });
    }));
  }

  expandVariable(id, options = {}) {
    const generation = options.generation ?? this.generation;
    if (generation !== this.generation) {
      const error = new Error(`Stale variable snapshot: requested generation ${generation}, current generation ${this.generation}`);
      error.code = "STALE_GENERATION";
      throw error;
    }
    const node = this.nodes.get(id);
    if (!node) {
      const error = new Error(`Unknown or expired variable handle: ${id}`);
      error.code = "UNKNOWN_VARIABLE";
      throw error;
    }
    if (!node.expandable) return freeze({
      generation,
      variableId: id,
      offset: 0,
      totalChildCount: node.totalChildCount ?? 0,
      truncated: Boolean(node.truncated),
      hasMore: false,
      children: []
    });

    const offset = options.offset ?? 0;
    const requestedLimit = options.limit ?? this.limits.maxChildren;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new TypeError("offset must be a non-negative safe integer");
    if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1) throw new TypeError("limit must be a positive safe integer");
    const limit = Math.min(requestedLimit, this.limits.maxChildren);
    const entries = this.childEntries(node.value, this.limits.maxChildren);
    const selected = entries.items.slice(offset, offset + limit);
    const ancestors = [...node.ancestors, { value: node.value, id: node.id }];
    const children = selected.map(([name, value]) => this.snapshotVariable(name, value, {
      depth: node.depth + 1,
      ancestors
    }));
    return freeze({
      generation,
      variableId: id,
      offset,
      totalChildCount: entries.total,
      truncated: entries.total > this.limits.maxChildren,
      hasMore: offset + children.length < Math.min(entries.total, this.limits.maxChildren),
      children
    });
  }
}

export function snapshotVariables(scope, options = {}) {
  const store = new DebugValueStore(options);
  store.beginSnapshot(options.generation ?? 0);
  return store.snapshotScope(scope, options.scope ?? {});
}