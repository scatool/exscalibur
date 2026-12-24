# python/cpython format 2 acceptance

The source pin is `9d6fa5d99598f9bfd72cc48cdb163a9839e7dc10`. It was fetched with the explicit Git transport,
which records tree `fdb5b9885a63867727822f9c92a6be0828a8f152` and archive SHA-256
`87fe4f09a50b9c8ab3c1f5f936a4eccddd5093c7e3893a488a801e5fc7c51886`. The recovered tree has 5762 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:python/cpython@9d6fa5d99598f9bfd72cc48cdb163a9839e7dc10`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 134 catalog packages, 8 project subjects,
8 graphs, 134 views, 11 roots and 180 edges.

## Lock files

| Lock              | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| ----------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `Doc/pylock.toml` | uv         | 29      | 29    | 0         | 1       | 0                   | 0        |

Each `[[packages]]` entry is one view under the single `locked-packages` root of its
lock, with its native record, a PURL from the normalized name and recorded version, and
membership that is conditional exactly when the entry has a `marker` or `requires-python`.
"Own entry" counts local entries named like the project of the `pyproject.toml` beside the
lock: the project is the subject, not one of its packages. An entry without a `dependencies`
key has unknown adjacency, because recording dependencies is optional in the format; where
they are recorded, each one binds to the single entry it identifies ("Bindings").
No dependency of these locks is ambiguous or missing.

## Declarations

3 `pyproject.toml` inputs are a declared observation of their own with
3 scopes and 0 declarations.
3 requirements inputs retain 13 requests as written; included or constraint files are not followed.
One npm lockfile v3 (`Platforms/emscripten/browser_test/package-lock.json`) is a locked observation of 105 installed locations; its bindings follow npm's lookup through enclosing `node_modules` directories.
Declarations are never bound to lock entries: a lock does not say which of its entries a
declaration selects.

The format 1 baseline on `main` derived scope membership (`dependencies`, `optional.*`,
`group.*`, `env.*`) by matching pyproject and Hatch declarations against lock entries by
name. That inference is not part of this baseline.

`test/python-acceptance.test.ts` compares each native input with the baseline: every
lock entry, its record, PURL, membership predicate and recorded dependency binding; every
scoped declaration and its original value; catalog coverage and conservative query
completeness. It rejects unexpected issue codes and files, and requires that the graph
sources are exactly the matching inputs of the recovered tree. The old format 1 baseline
was not used as an oracle.

All 9 inputs matching the configured extractors are listed below. Three Gradle build files under `Platforms/Android/testbed` have no Gradle wrapper beside them and are not Gradle extractor inputs.

| Input                                                                   | SHA-256                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `Doc/includes/newtypes/pyproject.toml`                                  | `08f1a611684984ff5165b3542d6b764ad13f81ba10882bf86eb4cb5fef6097bc` |
| `Doc/pylock.toml`                                                       | `4960e0554d6b5c77e41abba4cc495071966cd872e7389a53244a31a215903c3d` |
| `Doc/requirements.txt`                                                  | `c05c67663655c6a4f4997d6d1efac79a940a046039a240a02eed96da74a53cb7` |
| `Lib/test/test_importlib/metadata/data/sources/example2/pyproject.toml` | `2dabaecb8e9b3d87a9e0c5ba7e7e360f016db570049d9ea677eb370ccb7b7f79` |
| `Platforms/emscripten/browser_test/package-lock.json`                   | `1c37e45a9566f6d07249efda2ba7264d1db245f9ef90b99693a4d25ff916cd02` |
| `Platforms/emscripten/browser_test/package.json`                        | `4e04e48a66b3c8ed5d2ae03305a9edb577cd0eafd13ea2227ccab31af975cc45` |
| `Tools/peg_generator/pyproject.toml`                                    | `8ca51521e0b4e31b2df44250b79a5783c9d216bc01389c348f68ead7b10718b8` |
| `Tools/requirements-dev.txt`                                            | `0d9e20d5c23c8ec17652a91e785fcb9d8b5e9ef559dfb498ff481d4bac77be70` |
| `Tools/requirements-hypothesis.txt`                                     | `40d2e4238cf3e0c51c199e992fde915fd6d407042f23884ba8e2140b93ff3bbf` |

Issues retained in the baseline:

- `pyprojecttoml.unsupported_project_metadata` — `Tools/peg_generator/pyproject.toml`: No supported project metadata table establishes runtime dependency coverage

- `requirementstxt.include_not_followed` — `Doc/requirements.txt`: Requirement/constraint input is not followed: -c constraints.txt

Baseline: `test/__snapshots__/python+cpython.json`, stored in the compact encoding, SHA-256
`ed623ca99934dc986856c7f31e655afc9a1ec9abe182df6f1f6dc0151398639f`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
