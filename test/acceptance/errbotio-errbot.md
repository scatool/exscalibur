# errbotio/errbot format 2 acceptance

The source pin is `af1bb75b933178cf4dc5ddc8a0e327d2c2bc21d8`. It was fetched with the explicit Git transport,
which records tree `7285ddd1cc737a1416ae7ac24359a75a1dd1ab27` and archive SHA-256
`2373faa35e716e325629979df5470bd934e42dd1f63bfc81b200ff8412b92f30`. The recovered tree has 351 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:errbotio/errbot@af1bb75b933178cf4dc5ddc8a0e327d2c2bc21d8`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 27 catalog packages, 6 project subjects,
6 graphs, 27 views, 13 roots and 61 edges.

## Lock files

| Lock          | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| ------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `pylock.toml` | uv         | 28      | 27    | 1         | 5       | 0                   | 0        |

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
8 scopes and 24 declarations.
4 requirements inputs retain 10 requests as written; included or constraint files are not followed.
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

All 6 inputs matching the configured extractors are listed below.

| Input                                         | SHA-256                                                            |
| --------------------------------------------- | ------------------------------------------------------------------ |
| `docs/requirements.txt`                       | `f880c0575e5af810199ffc343f6fbe625c908892a585edd62f79cf7e04508e10` |
| `pylock.toml`                                 | `9ac8d073f4c310ac585ee47f80bb12971905330cbb3786e1a1499bdd7d0352d8` |
| `pyproject.toml`                              | `47b3dba9a898d06808d43cdce4081f3f66c8c9a838f85ba10e237623747826b8` |
| `requirements.txt`                            | `0cac0e472eba3359aa79e9674ff11a5fd0484b9c465fc1cb774c30938edcc5d7` |
| `tests/assets/requirements_already_there.txt` | `6c7576743a7807c87876ffbb823f58241a18ce6cb194fdc9034a9daee8c0744a` |
| `tests/assets/requirements_never_there.txt`   | `806f7fd55fadccff415ecf555a953193b01fdd5388f210c28226080ac9307130` |

The baseline contains no issues.

Baseline: `test/__snapshots__/errbotio+errbot.json`, stored in the compact encoding, SHA-256
`ac2c97cf63b87af6da97e5350939cdce14fce8ce9d6667c4321b129c77ffde16`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
