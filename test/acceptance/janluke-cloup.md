# janluke/cloup format 2 acceptance

The source pin is `c5a3ceb867894feff2ad40856424300592e1a0c1`. It was fetched with the explicit Git transport,
which records tree `6c414bff2bc93a00438215b44d140bd439715b6f` and archive SHA-256
`967189ca48df703349205435bbdab56c3b517c91f968d19014811c4ec82450a2`. The recovered tree has 107 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:janluke/cloup@c5a3ceb867894feff2ad40856424300592e1a0c1`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 79 catalog packages, 4 project subjects,
4 graphs, 89 views, 4 roots and 91 edges.

## Lock files

| Lock                  | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| --------------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `pylock.code.toml`    | uv         | 1       | 1     | 0         | 0       | 0                   | 0        |
| `pylock.docs.toml`    | uv         | 52      | 52    | 0         | 52      | 0                   | 0        |
| `pylock.package.toml` | uv         | 36      | 36    | 0         | 17      | 0                   | 0        |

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
1 scope and 2 declarations.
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

| Input                 | SHA-256                                                            |
| --------------------- | ------------------------------------------------------------------ |
| `pylock.code.toml`    | `a090164231fcc57328ef3f69ccb30fb1e8b8b9d8f2c2c6c317cbd063f4b8ac01` |
| `pylock.docs.toml`    | `8871679692c40411b006f4e302781c6e7646a37c1ca805a4b6d78ce773c861db` |
| `pylock.package.toml` | `c426dc73cc41495d2d7dbd670da6085f70afbd8513dd784f87468d3dd653bb95` |
| `pyproject.toml`      | `df47474e4bbbf7dea3a6e92fb6831e6fe63611fc963b26a89613d8214435f97e` |

The baseline contains no issues.

Baseline: `test/__snapshots__/janluke+cloup.json`, stored in the compact encoding, SHA-256
`6ce5962a7d485ef9c59d98700e9dd0604da6d3d9a9b808c8d8b9b6f24f5f4e9a`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
