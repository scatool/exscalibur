# pypa/virtualenv format 2 acceptance

The source pin is `a7a62938ab91b7afa5b6d26652c920a70e8ca25b`. It was fetched with the explicit Git transport,
which records tree `e7f8c7ece135d734ecbfd94950bdeebe6ae65933` and archive SHA-256
`a3b873b3c2a151c1377fd24135901dc07eba98bcab79c0d9d3121e2a06f9d76a`. The recovered tree has 344 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:pypa/virtualenv@a7a62938ab91b7afa5b6d26652c920a70e8ca25b`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 167 catalog packages, 4 project subjects,
4 graphs, 171 views, 24 roots and 541 edges.

## Lock files

| Lock                 | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| -------------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `pylock.toml`        | nab        | 164     | 164   | 0         | 164     | 80                  | 234      |
| `pylock.zipapp.toml` | nab        | 7       | 7     | 0         | 7       | 1                   | 2        |

Each `[[packages]]` entry is one view under the single `locked-packages` root of its
lock, with its native record, a PURL from the normalized name and recorded version, and
membership that is conditional exactly when the entry has a `marker` or `requires-python`.
"Own entry" counts local entries named like the project of the `pyproject.toml` beside the
lock: the project is the subject, not one of its packages. An entry without a `dependencies`
key has unknown adjacency, because recording dependencies is optional in the format; where
they are recorded, each one binds to the single entry it identifies ("Bindings").
No dependency of these locks is ambiguous or missing.

## Declarations

1 `pyproject.toml` input is a declared observation of its own with
21 scopes and 102 declarations, of which 14 are dependency-group includes preserved without expansion.
1 requirements input retains 32 requests as written; included or constraint files are not followed.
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

All 4 inputs matching the configured extractors are listed below.

| Input                           | SHA-256                                                            |
| ------------------------------- | ------------------------------------------------------------------ |
| `.oss-scanner/requirements.txt` | `3c9d8dd54e972c604dd087662a0549d8e7ff0f7361a4a0fadbb319a4420faad6` |
| `pylock.toml`                   | `b9adc3be6269631f60dded7582d158749263d2f36e0bbe84fef55e318903b0eb` |
| `pylock.zipapp.toml`            | `7fd828d8b48b2ac322a47f4a47bece2f43b62e35b23392484fe664201fae3edb` |
| `pyproject.toml`                | `38b65ece4af03c862728279fa9ecbfb2796876c91edd84c78fb283d469a11499` |

Issues retained in the baseline:

- `pyprojecttoml.group_include_unexpanded` — `pyproject.toml`: Dependency group includes are preserved without expansion

Baseline: `test/__snapshots__/pypa+virtualenv.json`, stored in the compact encoding, SHA-256
`ce5c83f5852886a7881cbc35ca3024f53f0fe62c60e36d04077805ef988f3646`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
