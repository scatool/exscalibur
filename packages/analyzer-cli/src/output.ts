import { omitAttributes, serializeResult, type AnalyzerResult } from "@scatool/analyzer-core";

export type OutputFormat = "compact" | "expanded";

/** Results are written for storage and transfer: compact by default, without native record copies. */
export function formatResult(
  result: AnalyzerResult,
  options: { format: OutputFormat; omitAttributes: readonly string[] },
): string {
  const reduced =
    options.omitAttributes.length > 0 ? omitAttributes(result, options.omitAttributes) : result;
  return options.format === "compact"
    ? serializeResult(reduced)
    : `${JSON.stringify(reduced, null, 2)}\n`;
}
