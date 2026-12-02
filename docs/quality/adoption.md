# Quality standard adoption record

`fitchmultz/pi-change-working-dir` adopts the [Strict Oxlint and Oxfmt Engineering Standard v5.8](https://fitchhub.com/standards/oxlint-oxfmt/v5.8.md). See [quality exceptions](quality-exceptions.md) for the remaining local exceptions.

## Runtimes and toolchain

- Node.js 24.22.3 or later in the 24.x line, or 26.13.1 and later. The manifest pins npm 12.2.0. Dependencies resolve from the public npm registry.
- Official Pi 1.7.0 and later, plus the maintained Fitch Pi fork. The official 1.7.0 SDK is the development pin. Shared CI checks the latest official release and the current fork `main` on Linux and macOS.

| Tool       | Installed version | Role                                              |
| ---------- | ----------------- | ------------------------------------------------- |
| Oxlint     | 1.96.0            | Lint gate                                         |
| tsrs       | 7.1.0-beta.tsrs8  | Type-aware lint backend, discovered by Oxlint     |
| Oxfmt      | 0.81.0            | Formatter                                         |
| TypeScript | 7.0.2             | Compiler gate (`tsc`)                             |
| oxc-parser | 0.156.0           | Reads source comments for the exception inventory |

## Source profiles and acceptance

- `.oxlintrc.json` uses Appendix A. The root `test*.ts` files use the test profile. `test-quality.ts` registers tests through the aliased `nodeTest` import from `node:test` (Section 6.4). The declaration and negative type-test overrides match no maintained files today.
- `tsconfig.json` checks the root TypeScript sources and `scripts/`. It uses NodeNext, the ES2024 library, explicit Node types, and the options needed for native Node TypeScript execution. The repository has no maintained JavaScript or handwritten declarations.
- `.oxfmtrc.json` assigns formatting to Oxfmt, including package manifest sorting. The repository has no generated source and no formatter ignore file.
- `npm run check` runs `check:lock`, `policy:check`, `format:check`, `lint`, `typecheck`, `test`, and `pack:check` independently. `npm run check:compat` runs the same gates except for `pack:check`.

The policy gate keeps the repository's exact dependency pins and minimum versions, verifies compiler settings and source membership using `tsc` and Oxlint, and checks the approved exception inventory. It does not compare the lint or formatter configuration to a copy of the standard. The lockfile gate rejects private registry references. The quality tests exercise the repository's policy and gate runner, including failure propagation.

## Structural limits

Production uses the v5.8 limits: complexity 10, nesting depth 3, five parameters, and 800 nonblank, non-comment lines per file. Tests keep the six-parameter limit and have no file-length cap. The former four-parameter limit still flags the host-fixed five-parameter `execute` callbacks in `index.ts` and `tool-wrapper.ts` on Oxlint 1.96.0. The five-parameter baseline lets both callbacks retain their required signatures without the QX-002 directives. No stricter local Oxlint rules remain outside the v5.8 baseline and applicable profiles.

## Verification

The [v5.8 adoption pull request](https://github.com/fitchmultz/pi-change-working-dir/pulls?q=is%3Apr+head%3Achore%2Foxlint-oxfmt-v5-8) records the integrated revision, local verification commands, and hosted compatibility results.
