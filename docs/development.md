# Development and compatibility

For installation and everyday use, see the [README](../README.md). The [reference](reference.md) documents execution details and extension integration.

## Local development

Requires Node.js 24.22.3 (24.x) or 26.13.1 and later and Pi 1.8.0 or later. Development dependencies currently use official Pi 1.8.0 and TypeBox 1.3.27; [`package.json`](../package.json) is the source of truth for the exact versions. Published to npm as `@fitchmultz/pi-change-working-dir` and installable from GitHub.

```sh
npm ci --ignore-scripts
pi -e ./index.ts
```

`/reload` refreshes extension code; restart after dependency changes.

## Verification

```sh
npm ci --ignore-scripts
npm run check
```

`check` runs the lockfile, policy, formatting, type-aware lint, compiler, test, and package checks independently. `policy:check` checks tool version floors, compiler settings, source coverage, and the approved exception inventory. See the [quality standard adoption record](quality/adoption.md) for the adopted version and toolchain. Shared compatibility CI uses `check:compat`, which runs the same gates except for the package check.

The tests exercise real Pi loading, native path traversal and Unicode targets, non-mutating admission/previews, directory restoration, policy-await snapshots, subprocess isolation, native edit rendering, structured prompt boundaries, and native Bash settings/output/cancellation. Run them without provider credentials in the environment. `check:lock` rejects private registry URLs. Use `https://registry.npmjs.org/` when regenerating the lockfile.

To test against another Pi installation:

```sh
PI_PACKAGE_DIR=/absolute/path/to/pi-coding-agent PI_COMPAT_HOST=fork npm test
```

## Compatibility coverage

CI qualifies official Pi and current [`fitchmultz/pi`](https://github.com/fitchmultz/pi) `main` on Linux (Node 24.22.3, the minimum) and Apple Silicon macOS (latest Node 24) with the shared `fitchmultz/.github` qualifier: package contracts, a fresh Git install, and the real bundled Pi CLI. Dropped host APIs are not qualification requirements.

The Bash fixture loads the real `background_command` extension through the selected SDK's optional factory when available, verifies the detached child's saved output and captured directory across a later selection change, and closes the owned job. Official SDKs without this factory report only that optional path unattempted; this is not a background pass. Background owners must capture the public directory-query result before awaiting spawn.

Read-json behavior beyond complete native schema inheritance still requires its own host-artifact qualification.

The qualification workflow is [`.github/workflows/pi-compatibility.yml`](../.github/workflows/pi-compatibility.yml). See the [changelog](../CHANGELOG.md) for historical compatibility changes.
