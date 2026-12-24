import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, posix } from "node:path";
import { expect, test } from "vite-plus/test";
import { createEmptyResult, filesExtractor, scanAndMarkFiles } from "./index.ts";

test("scanAndMarkFiles supports a context without global ignores", async () => {
  const dir = (await mkdtemp(join(tmpdir(), "excalibur-discovery-context-"))).replaceAll("\\", "/");

  try {
    await writeFile(join(dir, "package.json"), "");

    const markedFiles: string[] = [];
    await scanAndMarkFiles(
      {
        markFile: (file) => markedFiles.push(file),
      },
      dir,
      "**/package.json",
      [],
    );

    expect(markedFiles).toEqual([posix.join(dir, "package.json")]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("filesExtractor applies global ignore patterns during file discovery", async () => {
  const dir = (await mkdtemp(join(tmpdir(), "excalibur-global-ignore-"))).replaceAll("\\", "/");

  try {
    await mkdir(join(dir, "ignored"), { recursive: true });
    await writeFile(join(dir, "kept.txt"), "");
    await writeFile(join(dir, "ignored", "skipped.txt"), "");

    const extractor = filesExtractor({
      name: "test",
      version: 1,
      markFiles: async function (codebase: string) {
        await scanAndMarkFiles(this, codebase, "**/*.txt", []);
      },
      extractFile: async (file, _options, context) => ({
        ...createEmptyResult(context.codebaseId),
        packages: [{ purl: `pkg:generic/${basename(file)}`, evidence: [file] }],
        subprojects: [],
        issues: [],
      }),
    });

    const result = await extractor.extract(dir, undefined, { ignore: ["ignored/**"] });

    expect(result.packages).toEqual([{ purl: "pkg:generic/kept.txt", evidence: ["kept.txt"] }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
