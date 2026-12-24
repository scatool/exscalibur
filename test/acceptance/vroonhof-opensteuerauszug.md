# vroonhof/opensteuerauszug format 2 acceptance

The source pin is `e3fd21216c54368534db22c76844d9e281e83329`. It was fetched with the explicit Git transport,
which records tree `35a5da73c4102c9a9408714bfa13215333c3c272` and archive SHA-256
`d13f4364fb25a7e4bb01384ab5b4d74c826ca12874104fd842be85f63fce3ca7`. The recovered tree has 304 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:vroonhof/opensteuerauszug@e3fd21216c54368534db22c76844d9e281e83329`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 60 catalog packages, 2 project subjects,
2 graphs, 60 views, 3 roots and 88 edges.

## Lock files

| Lock          | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| ------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `pylock.toml` | uv         | 61      | 60    | 1         | 4       | 0                   | 0        |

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
2 scopes and 28 declarations.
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

All 2 inputs matching the configured extractors are listed below.

| Input            | SHA-256                                                            |
| ---------------- | ------------------------------------------------------------------ |
| `pylock.toml`    | `8ed21fe51d0d696ad4b3fc0acf2505b8b9b365b35987696dd0ac1f328089761e` |
| `pyproject.toml` | `19ad096960ccf29b54dde007e84bd581615e6d269249e8995738960a9e374dcf` |

The baseline contains no issues.

Baseline: `test/__snapshots__/vroonhof+opensteuerauszug.json`, stored in the compact encoding, SHA-256
`daf3b0e2eaec3599f71924b04aa4f24297819e8febeb9a423115a354f6da9071`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
