import { canonicalJson, compareStrings, uniqueRecords } from "./json.ts";
import { parseResult } from "./validate.ts";
import type {
  AnalyzerResult,
  DependencyGraph,
  DependencyRequest,
  DependencyRoot,
  DependencyView,
  ProjectReference,
  Completeness,
  ConditionEvaluator,
  DependencyClosure,
  DependencyEdge,
  JsonObject,
  PathCondition,
  ReachableDeclaration,
} from "./types.ts";

type TraversalState = {
  node: string;
  conditions: PathCondition[];
  unknownSelection: boolean;
};

type QueryOptions = {
  /** Explicit query environment; observed graph/root context is separately available to the evaluator. */
  context?: JsonObject;
  evaluateCondition?: ConditionEvaluator;
  /** Maximum distinct path states; exceeding it throws rather than returning a truncated closure. */
  maxStates?: number;
};

type GraphIndex = {
  graph: DependencyGraph;
  nodes: Map<string, DependencyView>;
  outgoingEdges: Map<string, DependencyEdge[]>;
};

function indexGraph(graph: DependencyGraph): GraphIndex {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const outgoingEdges = new Map<string, DependencyEdge[]>();
  for (const edge of graph.edges) {
    const outgoing = outgoingEdges.get(edge.from) ?? [];
    outgoing.push(edge);
    outgoingEdges.set(edge.from, outgoing);
  }

  return { graph, nodes, outgoingEdges };
}

function stateBudget(options: QueryOptions): number {
  const maxStates = options.maxStates ?? 100_000;
  if (!Number.isSafeInteger(maxStates) || maxStates < 1) {
    throw new Error("maxStates must be a positive safe integer");
  }
  return maxStates;
}

/**
 * Traverse one exact project/scope entry point in its recorded graph. Results concern that graph's
 * interpretation, not runtime usage or an inferred deployment. Optional selected edges are followed.
 * Native conditions are evaluated as a whole path, with declaring views and environment domains.
 */
export function queryDependencies(
  input: AnalyzerResult,
  options: QueryOptions & { graph: string; root: string },
): DependencyClosure {
  const maxStates = stateBudget(options);

  const result = parseResult(input);
  const graph = result.graphs.find((item) => item.id === options.graph);
  if (!graph) throw new Error(`Unknown dependency graph: ${options.graph}`);

  const root = graph.roots.find((item) => item.id === options.root);
  if (!root) throw new Error(`Unknown dependency root '${options.root}' in graph '${graph.id}'`);

  return traverse(indexGraph(graph), root, options, maxStates);
}

function traverse(
  { graph, nodes, outgoingEdges }: GraphIndex,
  root: DependencyRoot,
  options: QueryOptions,
  maxStates: number,
): DependencyClosure {
  const definite = new Set<string>();
  const conditional = new Set<string>();
  const declarations: ReachableDeclaration[] = [];
  const visited = new Set<string>();
  const pending: TraversalState[] = [{ node: root.node, conditions: [], unknownSelection: false }];

  // This query concerns an exact root, independently of whether every graph root was enumerated.
  let completeness: Completeness = "complete";
  const lowerCompleteness = (value: Completeness) => {
    if (value === "unknown" || (value === "partial" && completeness === "complete")) {
      completeness = value;
    }
  };

  const evaluatePath = (conditions: PathCondition[]) =>
    conditions.length === 0
      ? "true"
      : (options.evaluateCondition?.({ conditions, context: options.context ?? {}, graph, root }) ??
        "unknown");

  while (pending.length > 0) {
    const state = pending.pop()!;
    // The same view can be reached under different predicates or unknown selections. Visiting
    // only by node ID would lose those paths; identical complete states also terminate cycles.
    const stateKey = canonicalJson(state);
    if (visited.has(stateKey)) continue;
    if (visited.size >= maxStates) {
      throw new Error(
        `Dependency query exceeded maxStates (${maxStates}); no closure was returned`,
      );
    }
    visited.add(stateKey);

    const pathTruth = evaluatePath(state.conditions);
    if (pathTruth === "false") continue;

    const uncertain = state.unknownSelection || pathTruth === "unknown";
    if (state.node !== root.node) {
      (uncertain ? conditional : definite).add(state.node);
    }

    const node = nodes.get(state.node)!;
    lowerCompleteness(node.dependencyCompleteness);

    for (const edge of outgoingEdges.get(state.node) ?? []) {
      // Constraints affect native selection, but never introduce ordinary dependency reachability.
      if (edge.relation !== "depends-on" || edge.selection === "excluded") continue;

      const conditions =
        edge.condition === undefined
          ? state.conditions
          : uniqueRecords([...state.conditions, { owner: edge.from, condition: edge.condition }]);
      const edgeTruth = evaluatePath(conditions);
      if (edgeTruth === "false") continue;

      const unknownSelection = state.unknownSelection || edge.selection === "unknown";
      const conditionalEdge = unknownSelection || edgeTruth === "unknown";
      if (edge.status === "resolved") {
        pending.push({ node: edge.to, conditions, unknownSelection });
      } else {
        declarations.push({
          dependency: edge,
          applicability: conditionalEdge ? "conditional" : "definite",
          conditions,
        });
        lowerCompleteness(edge.status === "declared" ? "unknown" : "partial");
      }
    }
  }

  // A definite path establishes membership even when another path remains conditional.
  const conditionalNodes = [...conditional]
    .filter((node) => !definite.has(node))
    .sort(compareStrings);
  if (conditionalNodes.length > 0) lowerCompleteness("partial");

  return {
    graph: graph.id,
    root: root.id,
    interpretation: graph.interpretation,
    definite: [...definite].sort(compareStrings),
    conditional: conditionalNodes,
    declarations: uniqueRecords(declarations),
    completeness,
  };
}

/** Package-level dependencies of one project scope in one observation. */
export type ScopePackages = {
  graph: string;
  root: string;
  project: ProjectReference;
  scope: string;
  extractor: string;
  interpretation: DependencyGraph["interpretation"];
  /** Completeness of this root's closure, as reported by `queryDependencies`. */
  completeness: Completeness;
  /** PURLs of views reached on a proven path, without the project itself. */
  packages: string[];
  /** PURLs reached only on paths that are not proven applicable. */
  conditionalPackages: string[];
  /** The subset of both lists that the scope depends on directly. */
  direct: string[];
  /** Reachable requests that have no resolved target. */
  unresolved: DependencyRequest[];
};

/**
 * The simple package-level reading of a result: for every root of every graph, the PURLs in its
 * dependency closure. It is derived per root from the contextual graph, so two scopes never share
 * reachability through a package they both contain. Graphs are not merged: a project scope that
 * several observations describe (declared, locked, resolved) yields one entry per observation,
 * and the caller chooses by `interpretation`. Distinct views of one package collapse to its PURL.
 */
export function listScopePackages(
  input: AnalyzerResult,
  options: QueryOptions & { graphs?: readonly string[] } = {},
): ScopePackages[] {
  const maxStates = stateBudget(options);
  const result = parseResult(input);
  const selected = options.graphs === undefined ? undefined : new Set(options.graphs);
  for (const id of selected ?? [])
    if (!result.graphs.some((graph) => graph.id === id))
      throw new Error(`Unknown dependency graph: ${id}`);

  const scopes: ScopePackages[] = [];
  for (const graph of result.graphs) {
    if (selected !== undefined && !selected.has(graph.id)) continue;
    const index = indexGraph(graph);
    for (const root of graph.roots) {
      const closure = traverse(index, root, options, maxStates);
      const purls = (views: readonly string[]) =>
        new Set(
          views.map((id) => index.nodes.get(id)!.purl).filter((p) => p !== root.project.purl),
        );
      const packages = purls(closure.definite);
      const conditionalPackages = [...purls(closure.conditional)].filter(
        (purl) => !packages.has(purl),
      );
      const reached = new Set([...packages, ...conditionalPackages]);
      const direct = purls(
        (index.outgoingEdges.get(root.node) ?? []).flatMap((edge) =>
          edge.status === "resolved" && edge.relation === "depends-on" ? [edge.to] : [],
        ),
      );
      scopes.push({
        graph: graph.id,
        root: root.id,
        project: root.project,
        scope: root.scope,
        extractor: graph.source.extractor,
        interpretation: graph.interpretation,
        completeness: closure.completeness,
        packages: [...packages].sort(compareStrings),
        // A package with one definite view is a definite package.
        conditionalPackages: conditionalPackages.sort(compareStrings),
        // Excluded or inapplicable direct edges never reach their target.
        direct: [...direct].filter((purl) => reached.has(purl)).sort(compareStrings),
        unresolved: uniqueRecords(closure.declarations.map((item) => item.dependency.requested)),
      });
    }
  }

  return scopes;
}
