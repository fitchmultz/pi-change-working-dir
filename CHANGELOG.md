# Changelog

## 0.6.3 - 2026-12-05

<!-- npm-release:unreleased:start -->
<!-- npm-release:unreleased:end -->

- docs: add archive notice pointing to active home (#83) ([6ac5eac](https://github.com/fitchmultz/pi-change-working-dir/commit/6ac5eac5dcdbaf43aee843d51bc75493480f2d86))

### What's Changed

- docs: add archive notice by @fitchmultz in https://github.com/fitchmultz/pi-change-working-dir/pull/83

**Full Changelog**: https://github.com/fitchmultz/pi-change-working-dir/compare/v0.6.2...v0.6.3

## 0.6.2 - 2026-12-04

<!-- npm-release:unreleased:start -->
<!-- npm-release:unreleased:end -->

- test: pin google-generative-ai API on legacy Gemini context fixture (#81) ([7ea8464](https://github.com/fitchmultz/pi-change-working-dir/commit/7ea8464690cb60bc2212df0213e39bb78ff4d4aa))

### What's Changed

- test: pin google-generative-ai API on legacy Gemini context fixture by @fitchmultz in https://github.com/fitchmultz/pi-change-working-dir/pull/81
- perf: read session branch metadata without hydrating archived images by @fitchmultz in https://github.com/fitchmultz/pi-change-working-dir/pull/82

**Full Changelog**: https://github.com/fitchmultz/pi-change-working-dir/compare/v0.6.1...v0.6.2

## 0.6.1 - 2026-12-04

- Raise the tested Pi floor to 1.8.0.
- Preserve the leading prompt when `change_dir` runs on Gemini, Bedrock, or another model that folds system messages into the prompt. Send directory changes and restore notices in place as user-role context on those models, and keep system updates on models that support them.
- Raise the Pi floor to 1.5.2 and use Node 24 built-ins (`posix.matchesGlob`, `crypto.hash`, and `util.parseArgs`) in `scripts/check-policy.ts`.
- Keep the kept reasoning across a compaction with a provider summary block after a directory change. On a host that starts the compacted context with such a block, the directory update carried over the compaction stood between the block and the kept messages, and Anthropic then dropped every thinking block of the kept turns (measured with `claude-fable-5-2`: 2 of 2 and 4 of 4 after two compactions). With a block the update now follows the compaction summary. A context without a block is unchanged.
- Keep the leading system message of a session the same across every compaction, whatever directory changes the session made. The first compaction after a directory change moved the new directory into that message, so the first request after it read only the tool list from the provider cache and wrote the prompt again. The leading message now always states the directory the session started with. The directory in effect before the context window follows as one update directly after the leading system messages, where the prompt and the tool changes that a compaction keeps there are still read from the cache. A directory selected with `/cwd` before the first prompt is sent the same way, so that request starts with the prompt and the tool list.
- Keep the leading system message of a session that starts from a copy of another journal in a different directory, such as a context-forked child. The directory in that message came from the running process, so the copy sent a different leading prompt than the original: Anthropic dropped every earlier thinking block and read nothing after the tool list from cache. The directory now comes from the journal (the directory its first system message recorded), and the copy saves its own directory as a later update, which also survives its own compactions.
- Return the host tool's own error when a part of a `read`, `grep`, `ls`, or `find` target does not exist. The adapter raised its own `stat` error before the host tool ran, so a host that adds a hint to that error (the nearest existing directory and its closest names) never reached the model. On official Pi the text changes from `ENOENT: no such file or directory, stat '<path>'` to the native form: `ENOENT: no such file or directory, access '<path>'` for `read`, `Path not found: <path>` for `ls` and `grep`, and the `fd` message for `find`.
- Tell the model to put `change_dir` first in the same response as the calls that need the new directory. The previous guideline read as "send it alone", which cost one model request per directory change.
- Adopt Strict Oxlint and Oxfmt Engineering Standard v5.1.2: qualified toolchain (oxlint 1.90.0 with the type-aware checker, oxfmt 0.75.0), policy verification against the adopted baseline with isolated drift tests, typed production modules with zero lint findings, repaired test sources, and the lint gate in acceptance.

## 0.6.0 - 2026-10-01

- Require Pi 1.0.0; qualify the exact official cohort and TypeBox 1.3.27 without dropped fork checkpoint, Bash-cwd-hook, or file-publisher dependencies.
- Preserve public native file/shell factories and read schema/output inheritance, captured cwd, queue aliases, trust isolation, and legacy journal restoration.
- Check cancellation before changing the directory. Reset failed-batch state at turn start rather than registering an actionable no-op turn-end boundary.
- Reuse the presentation baseline across appended ancestry; reconstruct only after compaction, branch changes, or restore, retaining system deltas and legacy snapshots.

## 0.5.3 - 2026-10-01

- Qualify against official Pi 0.99.2 and the maintained fork using shared automation v1.0.1 and npm 12.2.0.
- Require Node.js 24.15 or later and develop with TypeScript 7.
- Qualify fork background commands in the selected working directory.
- Resolve final file and search paths against the captured working directory after other extensions adjust tool inputs.
- Keep the selected working directory unchanged when trying read filename fallbacks.
- Preserve literal leading `@` filenames in file and search tools, preventing reads and writes from targeting a different file.
- Stop remaining tool calls in a batch after `change_dir` fails, preventing a relative write from overwriting a file in the previous directory.
- Preserve namespaced custom-tool arguments when their names match built-in tools.
- Keep an explicitly selected directory pinned when the session started through a symlink, even if both paths initially resolve to the same place. `/cwd -` reports the original directory after resetting.

## 0.5.2 - 2026-09-22

- Preserve native filesystem traversal and exact Unicode filenames across default file/search tools, `change_dir`, and `/cwd` on official Pi and the fork.
- Keep admission and previews non-mutating, reject invalid traversal without changing file contents, and retain captured invocation paths in execution and replay.
- Preserve native mutation ordering, read filename fallbacks, path labels, and executable oversized-read hints.
- Add native path regressions, including native Windows filesystem comparisons.
- Qualify against official Pi 0.87.1 and compatible forks.

## 0.5.1 - 2026-09-22

- Correct the native settlement compatibility fixture to inspect the low-level agent signal. The 0.5.0 runtime behavior is unchanged.

## 0.5.0 - 2026-09-22

- Expose one session-scoped execution-directory interface for cooperating extensions, including explicit child-directory initialization.
- Route default native file, search, Bash, and PowerShell tools through captured invocation directories while retaining native execution, cancellation, output, and file queues.
- Keep speculative edit previews and final results on the admitted file, including literal working-directory names.
- Preserve prompt prefixes with structured directory updates through commands, tool turns, branch restoration, compaction, and supported fresh-context boundaries.
- Enable strict JSON Schema for `change_dir` and initialize correctly for SDK prompts without an explicit extension bind.
- Remove process-global spawn interception, custom-tool argument rewriting, and unused FFF integration. Custom extensions resolve their own operation directory through the public interface; explicit process directories remain untouched.
- Preserve project settings, trust, instructions, session identity, reset behavior, and the existing distinction between unavailable saved directories and removed live directories.
- Qualify the portable implementation on official Pi 0.87.0 and the matching fork.

## 0.4.3 - 2026-09-19

- Keep native CLI Bash working on released Pi after the original directory is removed, preserving configured shell and command prefix through Pi's native Bash factory.
- Preserve existing custom Bash tools and user-Bash handler ordering; use the configured shell for the local user-Bash fallback.

## 0.4.2 - 2026-09-18

- Require an accessible working directory for filesystem, edit, and subagent calls, preventing writes from silently recreating a removed worktree without Git metadata. Absolute paths also require recovery with `change_dir` or restoration of the directory, covering path aliases and host-specific normalization.
- Document the unresolved FFF search-scoping and result-path bugs after directory changes.

## 0.4.1 - 2026-09-06

- Use Pi's optional native Bash cwd hook before directory checks, so Bash keeps working after the original session directory is removed.
- Preserve the configured shell and selected `user_bash` executor on hook-capable hosts. Older hosts retain legacy routing and still require the original session directory.
- Add a native integration regression covering removed directories, shell configuration, session environment, and custom user Bash operations.

## 0.4.0 - 2026-08-12

- Patch `child_process.spawn` so `pi.exec` and other session-cwd or cwd-less spawns follow the virtual working directory on Node-hosted Pi. Explicit spawn `cwd` values other than the session directory are unchanged. Bun-hosted Pi cannot rebind an already-imported ESM `spawn`.

## 0.3.0 - 2026-08-09

- Serialize native sibling tool calls around `change_dir`, preventing dependent calls from running in the previous directory.
- Route `ffgrep`, `fffind`, and pi-subagents' `subagent` through the virtual working directory, including result rebasing and safe pagination for session descendants.
- Canonicalize and validate accessible directories, reject control-character paths before they reach tools, support built-in `file://` paths, and avoid duplicate persistence entries.
- Preserve literal leading `@` names for custom tools such as `apply_edits`; only Pi's built-ins treat `@` as path syntax.
- Restore malformed session entries safely, clear stale footer state on shutdown, and rewrite Pi's authoritative final cwd prompt line.
- Add package metadata and a minimal npm payload so the GitHub release is ready for later npm publication.
- Document extension ordering, explicit parallel batches, FFF autocomplete, user-bash composition, and remaining project-scope limitations.

## 0.2.0 - 2026-08-06

- Require Pi 0.84.0 or later.
- Use Pi 0.84's direct `typebox` tool-schema import and required tool-result shape.
- Restore the branch-specific working directory after `/tree` navigation.
- Add type-checking and pin Pi 0.84.0 for development validation.

## 0.1.1 - 2026-08-05

- Show `~` instead of the full home directory in the footer status.

## 0.1.0 - 2026-08-02

- Initial release.
