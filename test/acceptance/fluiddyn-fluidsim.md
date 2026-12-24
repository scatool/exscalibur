# fluiddyn/fluidsim format 2 acceptance

The source pin is `63738e48b65f574f6c6f446ddb8044809040b180`. It was fetched with the explicit Git transport,
which records tree `0b76d0c7aeea3cf98ee14d7198b62b1259c9199e` and archive SHA-256
`4a033e7caad6504dd7ec730c223ace9347d4165aa4e177310bdb2609090ac97f`. The recovered tree has 790 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:fluiddyn/fluidsim@63738e48b65f574f6c6f446ddb8044809040b180`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 194 catalog packages, 5 project subjects,
5 graphs, 194 views, 13 roots and 243 edges.

## Lock files

| Lock          | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| ------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `pylock.toml` | pdm        | 194     | 194   | 0         | 194     | 0                   | 0        |

Each `[[packages]]` entry is one view under the single `locked-packages` root of its
lock, with its native record, a PURL from the normalized name and recorded version, and
membership that is conditional exactly when the entry has a `marker` or `requires-python`.
"Own entry" counts local entries named like the project of the `pyproject.toml` beside the
lock: the project is the subject, not one of its packages. An entry without a `dependencies`
key has unknown adjacency, because recording dependencies is optional in the format; where
they are recorded, each one binds to the single entry it identifies ("Bindings").
No dependency of these locks is ambiguous or missing.

## Declarations

2 `pyproject.toml` inputs are a declared observation of their own with
10 scopes and 45 declarations.
2 requirements inputs retain 4 requests as written; included or constraint files are not followed.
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

All 5 inputs matching the configured extractors are listed below.

| Input                                                                   | SHA-256                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `doc/examples/forcing_anisotropic_3d/toro2022/occigen/requirements.txt` | `83f445e401cdee1abfacf6a521d87da7edd6b3e418e874cb310e6cf024c1d386` |
| `doc/examples/requirements_tests.txt`                                   | `a289ba73acbd5364833d467558f8310d0ada06ab5bcc6ce02fcfa6c18b3aa7dc` |
| `lib/pyproject.toml`                                                    | `c3712dffb57f29581b3b4fb11843ed429194ef757b2beeda3b46d1577b074616` |
| `pylock.toml`                                                           | `2b4299e9e5dbf3bd93f930f5025004dfd4569ceba9c1c30dac802976aca17db2` |
| `pyproject.toml`                                                        | `3244cf8b8b6ecd503ac51acbd1a311171ed87456fd0001f3dbd0ef0c9d901c5d` |

The baseline contains no issues.

Baseline: `test/__snapshots__/fluiddyn+fluidsim.json`, stored in the compact encoding, SHA-256
`02acbf5abcfe475d370d643cde2f78ce73953adc9a787df7c5db8283d8205153`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
