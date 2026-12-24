# @scatool/analyzer-plugin-python

**Note**: This plugin is experimental.

Python ecosystem analyzer plugin for Exscalibur.

## Requirements

None.

## Usage

```typescript
import {
  pipfileLockExtractor,
  poetryLockExtractor,
  pdmLockExtractor,
  pyLockExtractor,
  pyprojectTomlExtractor,
  requirementsTxtExtractor,
  // ... include future extractors in this list
} from "@scatool/analyzer-plugin-python";

const result = await pyLockExtractor.extract("path/to/codebase"); // example with pyLockExtractor
```

## Dependency Extractors

Every input file is an observation of its own. Declarations (`pyproject.toml`,
`requirements*.txt`) report requests as written; locks report the packages and bindings the
lock records. A declaration is never bound to a lock entry by name: a lock does not say which
of its entries a declaration selects. See the
[result contract](../analyzer-core/src/result/README.md) for the model.

### pyprojectTomlExtractor

Extracts: `pyproject.toml` definition files as declared scopes (`dependencies`, `optional.<extra>`,
`group.<name>`, `dev-dependencies`), also beside a lockfile. Dependency-group includes are preserved
without expansion.

### requirementsTxtExtractor

Extracts: `requirements*.txt` definition files as declared requests. Included requirement and
constraint files are not followed.

### pyLockExtractor

Extracts: `pylock.toml` / `pylock.<name>.toml` lockfiles
([specification](https://packaging.python.org/en/latest/specifications/pylock-toml/)), one
observation per file.

- Every `[[packages]]` entry is a package view under one `locked-packages` scope. Its membership is
  conditional when the entry has a `marker` or `requires-python`.
- Recorded `dependencies` are bound to the single entry they identify. Entries without a
  `dependencies` key have unknown dependencies, because recording them is optional.
- The `pyproject.toml` beside the lock is read only to recognize the project's own lock entry,
  which is the subject of the lock rather than one of its packages.
- Unsupported major `lock-version`s are errors, newer minor versions are warnings.

Scopes derived by matching `pyproject.toml` or Hatch environment declarations (`hatch.toml`,
`[tool.hatch.envs]`) against lock entries are not reported.

Note on complexity: Many tools are nowadays able to produce `pylock.toml` files, which is becoming the new Python standard for lockfiles
and reproducible installations. The following figure gives a non-exhaustive overview about common tools and artifacts
which can currently generate `pylock.toml` files (as of December 2026):
![pylock_overview.png](doc/pylock_overview.png)

### poetryLockExtractor

Extracts: `poetry.lock` lockfiles. The `pyproject.toml` beside the lock is reported as a separate
declared observation.

### pdmLockExtractor

Extracts: `pdm.lock` lockfiles. The `pyproject.toml` beside the lock is reported as a separate
declared observation.

### pipfileLockExtractor

Extracts: `Pipfile.lock` lockfiles with their `default` and `develop` groups.
