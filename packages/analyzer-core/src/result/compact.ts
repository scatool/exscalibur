import { canonicalJson, normalizeJson } from "./json.ts";
import { parseResult, projectKey } from "./validate.ts";
import type { AnalyzerResult, JsonObject, JsonValue } from "./types.ts";

/**
 * Lossless storage/transfer encoding of an analyzer result. It changes representation only:
 * `decodeResult(encodeResult(result))` is deeply equal to `result`. See WIRE_FORMAT.md.
 */
export const COMPACT_ENCODING = "compact/1";

/** A run of consecutive pool indexes `[first, count]`, or one index. */
type IndexRun = number | [number, number];

type Defaults = { view: JsonObject; edge: JsonObject };

export type CompactAnalyzerResult = JsonObject & {
  formatVersion: 2;
  encoding: typeof COMPACT_ENCODING;
  codebase: string;
  packages: JsonValue[];
  subprojects: JsonValue[];
  issues: JsonValue[];
  /** Most frequent value of selected fields; a record omits a field that equals its default. */
  defaults: Defaults;
  /** Distinct dependency view records, shared by every graph that contains an equal record. */
  views: JsonObject[];
  /** Distinct dependency records. `from`/`to` are indexes into `views`. */
  edges: JsonObject[];
  graphs: JsonObject[];
};

// Typed fields only: `null` is never a valid value for them, so it can mark "absent, not default".
const VIEW_DEFAULT_FIELDS = ["dependencyCompleteness", "evidence"] as const;
const EDGE_DEFAULT_FIELDS = [
  "relation",
  "status",
  "selection",
  "kind",
  "optional",
  "evidence",
] as const;
const RESERVED_KEYS = ["encoding", "defaults", "views", "edges"] as const;

/** Conventional declaration identity; encoded as `0` instead of repeating its three parts. */
function conventionalRequestId(from: string, kind: unknown, name: unknown): string | undefined {
  return typeof kind === "string" && typeof name === "string"
    ? JSON.stringify([from, kind, name])
    : undefined;
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sameJson(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

/** Append-only table of distinct records keyed by canonical JSON. */
class Pool {
  readonly records: JsonObject[] = [];
  private readonly indexes = new Map<string, number>();

  add(record: JsonObject): number {
    const key = canonicalJson(record);
    let index = this.indexes.get(key);
    if (index === undefined) {
      index = this.records.length;
      this.indexes.set(key, index);
      this.records.push(record);
    }
    return index;
  }
}

function encodeRuns(indexes: readonly number[]): IndexRun[] {
  const runs: IndexRun[] = [];
  for (let start = 0; start < indexes.length;) {
    let end = start + 1;
    while (end < indexes.length && indexes[end] === indexes[end - 1]! + 1) end++;
    const count = end - start;
    // A pair costs about as much as two indexes; shorter runs stay literal.
    if (count >= 3) runs.push([indexes[start]!, count]);
    else for (let i = start; i < end; i++) runs.push(indexes[i]!);
    start = end;
  }
  return runs;
}

function decodeRuns(runs: unknown, limit: number, subject: string): number[] {
  if (!Array.isArray(runs)) throw new Error(`Compact result ${subject} must be an index list`);
  const indexes: number[] = [];
  const check = (value: unknown): number => {
    if (!Number.isSafeInteger(value) || (value as number) < 0)
      throw new Error(`Compact result ${subject} contains an invalid index`);
    return value as number;
  };
  for (const run of runs) {
    const [first, count] = Array.isArray(run)
      ? run.length === 2
        ? [check(run[0]), check(run[1])]
        : [Number.NaN, 0]
      : [check(run), 1];
    if (!(first + count <= limit))
      throw new Error(`Compact result ${subject} references a record outside its table`);
    for (let i = 0; i < count; i++) indexes.push(first + i);
  }
  return indexes;
}

/** The value whose omission saves the most bytes; `undefined` when absence is already cheapest. */
function chooseDefaults(records: readonly JsonObject[], fields: readonly string[]): JsonObject {
  const defaults: JsonObject = {};
  for (const field of fields) {
    const sizes = new Map<string, number>();
    let absent = 0;
    for (const record of records) {
      if (!Object.hasOwn(record, field)) {
        absent++;
        continue;
      }
      const text = canonicalJson(record[field]);
      // Each occurrence costs `"field":value,`.
      sizes.set(text, (sizes.get(text) ?? 0) + field.length + text.length + 4);
    }
    let best: string | undefined;
    for (const [text, size] of sizes)
      if (
        best === undefined ||
        size > sizes.get(best)! ||
        (size === sizes.get(best) && text < best)
      )
        best = text;
    // With a default, every absent field must be written as `"field":null,`.
    if (best !== undefined && sizes.get(best)! > absent * (field.length + 8))
      defaults[field] = JSON.parse(best) as JsonValue;
  }
  return defaults;
}

function applyDefaults(record: JsonObject, defaults: JsonObject): JsonObject {
  const copy: JsonObject = { ...record };
  for (const [field, value] of Object.entries(defaults)) {
    if (!Object.hasOwn(copy, field)) copy[field] = null;
    else if (sameJson(copy[field], value)) delete copy[field];
  }
  return copy;
}

function restoreDefaults(record: JsonObject, defaults: JsonObject): JsonObject {
  const copy: JsonObject = { ...record };
  for (const [field, value] of Object.entries(defaults)) {
    if (!Object.hasOwn(copy, field)) copy[field] = structuredClone(value);
    else if (copy[field] === null) delete copy[field];
  }
  return copy;
}

/** Encode a valid result without changing its meaning. Record and array order are preserved. */
export function encodeResult(input: AnalyzerResult): CompactAnalyzerResult {
  const result = parseResult(input) as unknown as JsonObject & AnalyzerResult;
  for (const key of RESERVED_KEYS)
    if (Object.hasOwn(result, key))
      throw new Error(`Result field '${key}' is reserved by the compact encoding`);

  const packageIndex = new Map(result.packages.map((pkg, index) => [pkg.purl, index]));
  const projectIndex = new Map(
    result.subprojects.map((project, index) => [projectKey(project), index]),
  );

  const views = new Pool();
  const edges = new Pool();

  const graphs = result.graphs.map((graph) => {
    const viewIndexById = new Map<string, number>();
    const nodes = graph.nodes.map((node) => {
      const view = { ...node } as unknown as JsonObject;
      if (node.project === undefined) {
        const index = packageIndex.get(node.purl)!;
        view.purl = index;
        // The catalog usually holds the same descriptor; refer to it instead of repeating it.
        const catalog = (result.packages[index]!.artifacts ?? []).map((item) =>
          canonicalJson(item),
        );
        if (node.artifacts !== undefined && catalog.length > 0)
          view.artifacts = node.artifacts.map((artifact) => {
            const position = catalog.indexOf(canonicalJson(artifact));
            return position < 0 ? (artifact as unknown as JsonObject) : position;
          });
      } else if (sameJson(Object.keys(node.project).sort(), ["definitionFile", "purl"])) {
        // A project view repeats its project's PURL; the catalog index restores both.
        view.project = projectIndex.get(projectKey(node.project))!;
        delete view.purl;
      }
      const index = views.add(view);
      viewIndexById.set(node.id, index);
      return index;
    });

    const dependencies = graph.edges.map((dependency) => {
      const edge = { ...dependency } as unknown as JsonObject;
      edge.from = viewIndexById.get(dependency.from)!;
      if (dependency.to !== undefined) edge.to = viewIndexById.get(dependency.to)!;
      const requested = dependency.requested;
      if (
        requested?.id !== undefined &&
        requested.id === conventionalRequestId(dependency.from, dependency.kind, requested.name)
      )
        edge.requested = { ...requested, id: 0 } as unknown as JsonObject;
      return edges.add(edge);
    });

    const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
    const roots = graph.roots.map((root) => {
      const compact = { ...root } as unknown as JsonObject;
      if (sameJson(root.project, nodeById.get(root.node)!.project)) delete compact.project;
      if (root.node === root.id) delete compact.node;
      return compact;
    });

    return {
      ...(graph as unknown as JsonObject),
      roots,
      nodes: encodeRuns(nodes),
      edges: encodeRuns(dependencies),
    };
  });

  const defaults: Defaults = {
    view: chooseDefaults(views.records, VIEW_DEFAULT_FIELDS),
    edge: chooseDefaults(edges.records, EDGE_DEFAULT_FIELDS),
  };

  return {
    ...result,
    encoding: COMPACT_ENCODING,
    defaults,
    views: views.records.map((view) => applyDefaults(view, defaults.view)),
    edges: edges.records.map((edge) => applyDefaults(edge, defaults.edge)),
    graphs,
  } as unknown as CompactAnalyzerResult;
}

function records(value: unknown, subject: string): JsonObject[] {
  if (!Array.isArray(value) || !value.every(isObject))
    throw new Error(`Compact result ${subject} must be an array of objects`);
  return value;
}

/** Restore the result that was encoded, then validate it like any other serialized result. */
export function decodeResult(value: unknown): AnalyzerResult {
  if (!isObject(value) || value.encoding !== COMPACT_ENCODING)
    throw new Error(`Expected a result with encoding '${COMPACT_ENCODING}'`);
  const { encoding: _, defaults, views, edges, graphs, ...rest } = value;
  if (!isObject(defaults) || !isObject(defaults.view) || !isObject(defaults.edge))
    throw new Error("Compact result defaults must contain view and edge objects");

  const packages = records(rest.packages, "packages");
  const subprojects = records(rest.subprojects, "subprojects");
  const lookup = (table: JsonObject[], index: unknown, subject: string): JsonObject => {
    const record = Number.isSafeInteger(index) ? table[index as number] : undefined;
    if (record === undefined) throw new Error(`Compact result references an unknown ${subject}`);
    return record;
  };

  const viewDefaults = defaults.view;
  const decodedViews = records(views, "views").map((encoded) => {
    const view = restoreDefaults(encoded, viewDefaults);
    if (typeof view.project === "number") {
      const project = lookup(subprojects, view.project, "project");
      view.project = { definitionFile: project.definitionFile!, purl: project.purl! };
      view.purl = project.purl!;
    } else if (typeof view.purl === "number") {
      const pkg = lookup(packages, view.purl, "package");
      view.purl = pkg.purl!;
      if (Array.isArray(view.artifacts))
        view.artifacts = view.artifacts.map((artifact) =>
          typeof artifact === "number"
            ? lookup(records(pkg.artifacts ?? [], "package artifacts"), artifact, "artifact")
            : artifact,
        );
    }
    return view;
  });

  const edgeDefaults = defaults.edge;
  const decodedEdges = records(edges, "edges").map((encoded) => {
    const edge = restoreDefaults(encoded, edgeDefaults);
    const from = lookup(decodedViews, edge.from, "source view").id as string;
    edge.from = from;
    if (Object.hasOwn(edge, "to")) edge.to = lookup(decodedViews, edge.to, "target view").id!;
    if (isObject(edge.requested) && edge.requested.id === 0) {
      const id = conventionalRequestId(from, edge.kind, edge.requested.name);
      if (id === undefined)
        throw new Error("Compact result uses a conventional request ID without kind and name");
      edge.requested = { ...edge.requested, id };
    }
    return edge;
  });

  const decodedGraphs = records(graphs, "graphs").map((graph) => {
    const nodes = decodeRuns(graph.nodes, decodedViews.length, "graph nodes").map(
      (index) => decodedViews[index]!,
    );
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    return {
      ...graph,
      roots: records(graph.roots, "graph roots").map((encoded) => {
        const root = { ...encoded };
        if (!Object.hasOwn(root, "node")) root.node = root.id!;
        if (!Object.hasOwn(root, "project")) {
          const project = nodeById.get(root.node)?.project;
          if (project === undefined)
            throw new Error("Compact result root omits a project its view does not supply");
          root.project = project;
        }
        return root;
      }),
      nodes,
      edges: decodeRuns(graph.edges, decodedEdges.length, "graph edges").map(
        (index) => decodedEdges[index]!,
      ),
    };
  });

  // Records shared between graphs above must become independent values; a structured clone
  // would preserve the sharing.
  return parseResult(JSON.parse(JSON.stringify({ ...rest, graphs: decodedGraphs })));
}

const RECORD_PER_LINE = new Set(["packages", "subprojects", "issues", "views", "edges", "graphs"]);

/**
 * Deterministic compact text: sorted keys, no insignificant whitespace except one line per
 * top-level record, which keeps large results diffable and streamable.
 */
export function serializeResult(result: AnalyzerResult): string {
  const encoded = normalizeJson(encodeResult(result));
  const members = Object.entries(encoded).map(([key, value]) => {
    const text =
      RECORD_PER_LINE.has(key) && Array.isArray(value) && value.length > 0
        ? `[\n${value.map((item) => JSON.stringify(item)).join(",\n")}\n]`
        : JSON.stringify(value);
    return `${JSON.stringify(key)}:${text}`;
  });
  return `{\n${members.join(",\n")}\n}\n`;
}

/** Read serialized result text in either the compact or the expanded representation. */
export function deserializeResult(text: string): AnalyzerResult {
  const value: unknown = JSON.parse(text);
  return isObject(value) && Object.hasOwn(value, "encoding")
    ? decodeResult(value)
    : parseResult(value);
}
