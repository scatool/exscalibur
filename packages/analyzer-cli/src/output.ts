import {
  projectResult,
  serializeResult,
  type AnalyzerResult,
  type AttributeTiers,
  type DetailLevel,
} from "@scatool/analyzer-core";

export type OutputFormat = "compact" | "expanded";

/** Results are written for storage and transfer: one detail level, compact unless asked otherwise. */
export function formatResult(
  result: AnalyzerResult,
  options: { format: OutputFormat; detail: DetailLevel; attributeTiers: AttributeTiers },
): string {
  const reduced = projectResult(result, {
    level: options.detail,
    attributeTiers: options.attributeTiers,
  });
  return options.format === "compact"
    ? serializeResult(reduced)
    : `${JSON.stringify(reduced, null, 2)}\n`;
}
