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

### pyprojectTomlExtractor

Extracts: `pyproject.toml` definition files as a fallback if no supported lockfiles are found in the codebase.

### requirementsTxtExtractor

Extracts: `requirements.txt` / `requirements-*.txt` definition files as a fallback if no supported lockfiles are found in the codebase.

### pyLockExtractor

Extracts: `pylock.toml` / `pylock.*.toml` lockfiles.

Additional files that can give more detailed scopes and project metadata for subprojects for extraction:

- `pyproject.toml`: modern universal standard in Python projects
- `hatch.toml` (Hatch tool): places `[tool.hatch]` tables of `pyproject.toml` in own file
- `requirements.txt`
- `setup.py`
- `Pipfile`

Note on complexity: Many tools are nowadays able to produce `pylock.toml` files, which is becoming the new Python standard for lockfiles
and reproducible installations. The following figure gives a non-exhaustive overview about common tools and artifacts
which can currently generate `pylock.toml` files (as of December 2026):
![](packages/analyzer-plugin-python/doc/pylock_overview.png)

### poetryLockExtractor

Extracts: `poetry.lock` lockfiles.

Additionally, the `pyproject.toml` definition file is used to gather better subproject information and scopes.

### pdmLockExtractor

Extracts: `pdm.lock` lockfiles.

Additionally, the `pyproject.toml` definition file is used to gather better subproject information and scopes.

### pipfileLockExtractor

Extracts: `Pipfile.lock` lockfiles.

Additionally, the `Pipfile` definition file is used to gather better subproject information and scopes.
