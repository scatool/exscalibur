export { extractor as cargoLockExtractor } from "./cargolock/index.ts";
export { extractor as cargoMetadataExtractor } from "./metadata/index.ts";
export { convertCargoMetadata } from "./metadata/converter.ts";
export type { CargoObservationOptions } from "./observation.ts";

/** View attributes holding verbatim copies of Cargo.lock package records. */
export const nativeRecordAttributes: readonly string[] = ["cargo:lockPackage"];
