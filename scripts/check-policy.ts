import { execFileSync } from "node:child_process";
import { globSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseSync } from "oxc-parser";
import { lt as semverLt, valid as semverValid } from "semver";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const repo = realpathSync(values.root ?? resolve(import.meta.dirname, ".."));
const problems: string[] = [];

const sources = globSync("**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}", {
  cwd: repo,
  exclude: [".git", ".pi", "node_modules"],
}).sort();

// File, rule and ID must match an approved exception in docs/quality/quality-exceptions.md.
const directiveInventory = new Map([
  ["cwd-context.ts:no-param-reassign:QX-001", 2],
  ["test-context.ts:no-param-reassign:QX-001", 2],
  ["tool-wrapper.ts:no-param-reassign:QX-001", 3],
  ["tool-wrapper.ts:no-unsafe-type-assertion:QX-004", 2],
  ["test-bash.ts:no-unsafe-type-assertion:QX-005", 1],
  ["test-host.ts:no-unsafe-type-assertion:QX-005", 1],
  ["test-paths.ts:no-unsafe-type-assertion:QX-005", 1],
  ["test-render.ts:no-unsafe-type-assertion:QX-005", 2],
  ["test.ts:no-unsafe-type-assertion:QX-005", 1],
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inspectTool(tool: string, args: string[]): string {
  return execFileSync(resolve(import.meta.dirname, "../node_modules/.bin", tool), args, {
    cwd: repo,
    encoding: "utf8",
  });
}

function checkTools(): void {
  const floors = {
    oxlint: "1.95.0",
    tsrs: "7.1.0-beta.tsrs6",
    oxfmt: "0.80.0",
    typescript: "7.0.2",
    "oxc-parser": "0.156.0",
  };
  const pkg: unknown = JSON.parse(readFileSync(resolve(repo, "package.json"), "utf8"));
  const dependencies = isRecord(pkg) ? pkg.devDependencies : undefined;
  for (const [name, floor] of Object.entries(floors)) {
    const value = isRecord(dependencies) ? dependencies[name] : undefined;
    const version = typeof value === "string" ? semverValid(value) : null;
    if (version === null || semverLt(version, floor)) {
      problems.push(`${name} must be pinned at ${floor} or later`);
    }
  }
}

function checkCompilerOptions(config: unknown): void {
  const options = isRecord(config) ? config.compilerOptions : undefined;
  if (!isRecord(options)) {
    throw new Error("tsc --showConfig did not report compiler options");
  }
  const required = {
    strict: true,
    noImplicitReturns: true,
    noFallthroughCasesInSwitch: true,
    noImplicitOverride: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noUncheckedSideEffectImports: true,
    forceConsistentCasingInFileNames: true,
    noCheck: false,
  };
  for (const [option, value] of Object.entries(required)) {
    if (options[option] !== value) {
      problems.push(`compiler option ${option} must be ${value}`);
    }
  }
}

function absoluteFiles(paths: string[]): Set<string> {
  return new Set(paths.filter((path) => path !== "").map((path) => resolve(repo, path)));
}

function checkCoverage(): void {
  const config: unknown = JSON.parse(inspectTool("tsc", ["--showConfig"]));
  checkCompilerOptions(config);
  const compiled = absoluteFiles(inspectTool("tsc", ["--listFilesOnly"]).trim().split(/\r?\n/u));
  const linted = absoluteFiles(
    inspectTool("oxlint", ["--debug=files", "."]).trim().split(/\r?\n/u),
  );
  for (const file of sources) {
    const path = resolve(repo, file);
    if (!compiled.has(path)) {
      problems.push(`${file}: outside the TypeScript project`);
    }
    if (!linted.has(path)) {
      problems.push(`${file}: missing from the Oxlint file list`);
    }
  }
}

function countFileDirectives(file: string, seen: Map<string, number>): void {
  const source = readFileSync(resolve(repo, file), "utf8");
  for (const comment of parseSync(file, source).comments) {
    const body = comment.value.trim();
    if (
      !/(?:eslint|oxlint)-(?:disable|enable)|@(?:ts-ignore|ts-expect-error|ts-nocheck|ts-check)\b/u.test(
        body,
      )
    ) {
      continue;
    }
    const match = /^oxlint-disable-next-line ([^\s,]+) -- (QX-\d+):\s+\S/u.exec(body);
    if (comment.type !== "Line" || match === null) {
      problems.push(`${file}: unauthorized suppression directive: ${body}`);
      continue;
    }
    const key = `${file}:${match[1] ?? ""}:${match[2] ?? ""}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (!directiveInventory.has(key)) {
      problems.push(`${key} is not in the exception inventory`);
    }
  }
}

function checkDirectives(): void {
  const seen = new Map<string, number>();
  for (const file of sources) {
    countFileDirectives(file, seen);
  }
  for (const [key, expected] of directiveInventory) {
    const count = seen.get(key) ?? 0;
    if (count !== expected) {
      problems.push(`${key}: expected ${expected} directive(s), found ${count}`);
    }
  }
}

checkTools();
checkCoverage();
checkDirectives();
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `Policy check passed: ${sources.length} maintained sources; ${directiveInventory.size} exception inventory entries.`,
);
