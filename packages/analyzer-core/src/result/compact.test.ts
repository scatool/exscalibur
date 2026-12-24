import { expect, test } from "vite-plus/test";
import fixtures from "./wire-fixtures.json";
import {
  COMPACT_ENCODING,
  createEmptyResult,
  decodeResult,
  deserializeResult,
  encodeResult,
  omitAttributes,
  parseResult,
  queryDependencies,
  serializeResult,
  type AnalyzerResult,
  type DependencyGraph,
} from "./index.ts";

const app = { purl: "pkg:npm/app@1.0.0", definitionFile: "package.json" };
const artifact = {
  location: "https://registry.example/widget-1.0.0.tgz",
  hashes: { sha512: "abc" },
  evidence: ["yarn.lock"],
};

function graph(id: string, scope: string): DependencyGraph {
  const root = `scope:${scope}`;
  return {
    id,
    source: { extractor: "yarnberry", files: ["yarn.lock"] },
    interpretation: "locked",
    rootCompleteness: "complete",
    roots: [{ id: root, node: root, project: app, scope }],
    nodes: [
      { id: root, purl: app.purl, project: app, dependencyCompleteness: "complete" },
      {
        id: "widget",
        purl: "pkg:npm/widget@1.0.0",
        locator: "widget@npm:1.0.0",
        dependencyCompleteness: "complete",
        evidence: ["yarn.lock"],
        artifacts: [artifact, { evidence: ["yarn.lock"], attributes: { "view:only": true } }],
        attributes: { "yarn:record": { version: "1.0.0" }, "npm:platform": { os: ["linux"] } },
      },
      {
        id: "react",
        purl: "pkg:npm/react@18.0.0",
        dependencyCompleteness: "unknown",
        attributes: { "yarn:record": { version: "18.0.0" } },
      },
    ],
    edges: [
      {
        from: root,
        to: "widget",
        status: "resolved",
        relation: "depends-on",
        selection: "selected",
        kind: scope,
        optional: false,
        evidence: ["yarn.lock"],
        requested: { id: JSON.stringify([root, scope, "widget"]), name: "widget", specifier: "^1" },
      },
      {
        from: "widget",
        to: "react",
        status: "resolved",
        relation: "depends-on",
        selection: "selected",
        kind: "dependencies",
        optional: false,
        evidence: ["yarn.lock"],
        requested: {
          id: JSON.stringify(["widget", "dependencies", "react"]),
          name: "react",
          specifier: "^18",
        },
        attributes: { "yarn:descriptor": "react@^18" },
      },
      {
        // No kind, optional or evidence: absence must survive although defaults exist.
        from: "widget",
        status: "declared",
        relation: "constrains",
        selection: "unknown",
        requested: { id: "native-id", name: "react-dom", specifier: "*" },
      },
    ],
  };
}

function sample(): AnalyzerResult {
  return parseResult({
    ...createEmptyResult("example:compact"),
    packages: [
      { purl: "pkg:npm/react@18.0.0", evidence: ["yarn.lock"] },
      { purl: "pkg:npm/widget@1.0.0", evidence: ["yarn.lock"], artifacts: [artifact] },
    ],
    subprojects: [app],
    graphs: [graph("yarnberry:a", "dependencies"), graph("yarnberry:b", "devDependencies")],
    "vendor:extension": { kept: [null, 1] },
  });
}

test("the compact encoding restores exactly the result it encoded", () => {
  const result = sample();
  expect(decodeResult(encodeResult(result))).toEqual(result);
  expect(deserializeResult(serializeResult(result))).toEqual(result);
});

test.each(fixtures.filter((fixture) => fixture.valid))(
  "compact round trip of wire fixture: $name",
  ({ result }) => {
    const parsed = parseResult(result);
    expect(deserializeResult(serializeResult(parsed))).toEqual(parsed);
  },
);

test("equal views and dependencies of separate graphs are stored once", () => {
  const encoded = encodeResult(sample());
  expect(encoded.encoding).toBe(COMPACT_ENCODING);
  // Two scope roots plus the shared widget and react views.
  expect(encoded.views).toHaveLength(4);
  // Two root requests plus the two shared widget dependencies.
  expect(encoded.edges).toHaveLength(4);
});

test("shared records do not pool adjacency between graphs", () => {
  const result = sample();
  // Only the second observation loses widget's dependency on react.
  result.graphs[1]!.edges = result.graphs[1]!.edges.filter((edge) => edge.to !== "react");
  const decoded = decodeResult(encodeResult(result));
  expect(decoded).toEqual(result);
  const reachable = (index: number) =>
    queryDependencies(decoded, {
      graph: decoded.graphs[index]!.id,
      root: decoded.graphs[index]!.roots[0]!.id,
    }).definite;
  expect(reachable(0)).toEqual(["react", "widget"]);
  expect(reachable(1)).toEqual(["widget"]);
});

test("decoded graphs do not share mutable records", () => {
  const decoded = decodeResult(encodeResult(sample()));
  expect(decoded.graphs[0]!.nodes[1]).not.toBe(decoded.graphs[1]!.nodes[1]);
  expect(decoded.graphs[0]!.roots[0]!.project).not.toBe(decoded.graphs[0]!.nodes[0]!.project);
});

test("defaults, references and conventional request IDs replace repeated values", () => {
  const encoded = encodeResult(sample());
  expect(encoded.defaults.edge).toMatchObject({ relation: "depends-on", status: "resolved" });
  const widget = encoded.views.find((view) => view.id === "widget")!;
  expect(widget.purl).toBe(1);
  expect(widget.artifacts).toEqual([
    0,
    { evidence: ["yarn.lock"], attributes: { "view:only": true } },
  ]);
  const root = encoded.views.find((view) => view.id === "scope:dependencies")!;
  expect(root).toMatchObject({ project: 0 });
  expect(root).not.toHaveProperty("purl");
  const ids = encoded.edges.map((edge) => (edge.requested as { id: unknown }).id);
  expect(ids).toEqual([0, 0, "native-id", 0]);
  const declared = encoded.edges.find((edge) => edge.status === "declared")!;
  expect(declared).toMatchObject({ kind: null, optional: null, evidence: null });
  expect((encoded.graphs[0]!.roots as unknown[])[0]).toEqual({
    id: "scope:dependencies",
    scope: "dependencies",
  });
});

test("serialized text is deterministic and keeps one record per line", () => {
  const text = serializeResult(sample());
  expect(serializeResult(deserializeResult(text))).toBe(text);
  expect(text.endsWith("\n}\n")).toBe(true);
  const encoded = JSON.parse(text);
  expect(text.split("\n").filter((line) => line.startsWith('{"')).length).toBe(
    encoded.packages.length +
      encoded.subprojects.length +
      encoded.views.length +
      encoded.edges.length +
      encoded.graphs.length,
  );
});

test("deserialization accepts the expanded representation", () => {
  const result = sample();
  expect(deserializeResult(JSON.stringify(result, null, 2))).toEqual(result);
});

test("fields used by the encoding cannot be additive result fields", () => {
  for (const key of ["encoding", "defaults", "views", "edges"])
    expect(() => encodeResult({ ...sample(), [key]: [] } as AnalyzerResult)).toThrow(/reserved/);
});

test.each([
  ["unknown encoding", (value: Record<string, unknown>) => (value.encoding = "compact/2")],
  ["missing defaults", (value: Record<string, unknown>) => delete value.defaults],
  ["view outside the table", (value: any) => (value.graphs[0].nodes = [[0, 99]])],
  ["malformed index run", (value: any) => (value.graphs[0].edges = [[0, 1, 2]])],
  ["negative index", (value: any) => (value.graphs[0].edges = [-1])],
  ["unknown source view", (value: any) => (value.edges[0].from = 99)],
  ["unknown package", (value: any) => (value.views[1].purl = 99)],
  ["unknown catalog artifact", (value: any) => (value.views[1].artifacts = [7])],
  ["conventional ID without a name", (value: any) => delete value.edges[0].requested.name],
])("rejects a compact result with %s", (_, corrupt) => {
  const encoded = JSON.parse(JSON.stringify(encodeResult(sample())));
  corrupt(encoded);
  expect(() => decodeResult(encoded)).toThrow();
});

test("omitting attributes keeps topology, identity and the remaining attributes", () => {
  const result = sample();
  const reduced = omitAttributes(result, ["yarn:record"]);
  const view = (id: string) => reduced.graphs[0]!.nodes.find((node) => node.id === id)!;
  const [widget, react] = [view("widget"), view("react")];
  expect(widget.attributes).toEqual({ "npm:platform": { os: ["linux"] } });
  expect(react).not.toHaveProperty("attributes");
  expect(reduced.graphs.map((item) => item.id)).toEqual(result.graphs.map((item) => item.id));
  expect(reduced.graphs.map((item) => item.edges)).toEqual(result.graphs.map((item) => item.edges));
  // The input is not modified.
  expect(result.graphs[0]!.nodes[1]!.attributes).toHaveProperty("yarn:record");
});
