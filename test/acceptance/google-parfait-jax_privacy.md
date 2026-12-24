# google-parfait/jax_privacy format 2 acceptance

The source pin is `e2650fd8b0fc6706535f37355e9ee48ac976aab4`. It was fetched with the explicit Git transport,
which records tree `26d9821975d37aa4799c189af528bb1e485bc45d` and archive SHA-256
`fff7a747ff01972f1e3762df393ba6b98fa8625f4ef00655d51df66c0930cdac`. The recovered tree has 132 files and no
`.gitmodules`.

This case entered the inventory on `main` together with the pylock.toml extractor. Its format 2 baseline was generated and accepted by an automated agent session (Claude Code) while merging `main` into the
format 2 branch, not by a maintainer. The comparison with native inputs described below is
executable and repeatable; nobody has read the baseline by hand.

All 17 extractors configured in `test/integration.test.ts` executed against this
source with namespace `integration:google-parfait/jax_privacy@e2650fd8b0fc6706535f37355e9ee48ac976aab4`.
Tools: Node.js 22.24.0, pnpm 12.23.0, Vite+ 1.8.0; semantic TOML checks use the pinned
smol-toml 1.9.1 parser. No external resolver was invoked by a matching input. No ERROR
issue was reported.

The normalized baseline contains 221 catalog packages, 2 project subjects,
2 graphs, 221 views, 7 roots and 264 edges.

## Lock files

| Lock          | Written by | Entries | Views | Own entry | Guarded | With `dependencies` | Bindings |
| ------------- | ---------- | ------- | ----- | --------- | ------- | ------------------- | -------- |
| `pylock.toml` | uv         | 222     | 221   | 1         | 41      | 0                   | 0        |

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
6 scopes and 43 declarations.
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
| `pylock.toml`    | `0075cafd5a543ef9da738701e4c83d9eacbcb981986f6d0a7a2e6cce756765d4` |
| `pyproject.toml` | `a4d3777f977683ab2f5b8e18c193e6e0353c99ef2511d928cb3485a41f7d5711` |

The baseline contains no issues.

Baseline: `test/__snapshots__/google-parfait+jax_privacy.json`, stored in the compact encoding, SHA-256
`8011f072b30cd28f8dcbe3efb3432945396cb840c99e923952f9142bdc2c2256`.

This establishes extraction and conservative source-model fidelity, not successful
native builds, installed dependency resolution or runtime membership.
