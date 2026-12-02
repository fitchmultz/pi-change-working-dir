import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test as nodeTest } from "node:test";

const repo = import.meta.dirname;

function run(args: string[]): { code: number | null; output: string } {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, args, { cwd: repo, encoding: "utf8", env });
  if (result.error !== undefined) {
    throw result.error;
  }
  return { code: result.status, output: `${result.stdout}${result.stderr}` };
}

function createIsolatedPolicyRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "cwd-policy-"));
  const files = [
    "package.json",
    "tsconfig.json",
    ".oxlintrc.json",
    ...globSync(["*.ts", "scripts/**/*.ts"], { cwd: repo }),
  ];
  for (const file of files) {
    const dest = join(root, file);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(join(repo, file), dest);
  }
  symlinkSync(join(repo, "node_modules"), join(root, "node_modules"), "dir");
  return root;
}

nodeTest("policy rejects uncovered sources and unauthorized directives", () => {
  const root = createIsolatedPolicyRoot();
  const check = () => run(["scripts/check-policy.ts", "--root", root]);
  try {
    const clean = check();
    assert.equal(clean.code, 0, clean.output);

    const uncovered = join(root, "tools", "uncovered.ts");
    mkdirSync(dirname(uncovered));
    writeFileSync(uncovered, "export const value = 1;\n");
    const coverage = check();
    assert.equal(coverage.code, 1, coverage.output);
    assert.match(coverage.output, /tools\/uncovered\.ts: outside the TypeScript project/);
    rmSync(uncovered);

    const config = join(root, ".oxlintrc.json");
    writeFileSync(
      config,
      '{\n  // Exclude a maintained file.\n  "ignorePatterns": ["test-host.ts"],\n}\n',
    );
    const lintCoverage = check();
    assert.equal(lintCoverage.code, 1, lintCoverage.output);
    assert.match(lintCoverage.output, /test-host\.ts: missing from the Oxlint file list/);
    cpSync(join(repo, ".oxlintrc.json"), config);

    const copied = join(root, "test-copied-directive.ts");
    writeFileSync(
      copied,
      "// oxlint-disable-next-line no-param-reassign -- QX-001: copied directive.\nconst value = 1;\n",
    );
    const copiedCheck = check();
    assert.equal(copiedCheck.code, 1, copiedCheck.output);
    assert.match(
      copiedCheck.output,
      /test-copied-directive\.ts:no-param-reassign:QX-001 is not in the exception inventory/,
    );
    rmSync(copied);

    const stray = join(root, "test-stray-directive.ts");
    writeFileSync(stray, "// eslint-disable-next-line no-console\nconsole.log(1);\n");
    const strayCheck = check();
    assert.equal(strayCheck.code, 1, strayCheck.output);
    assert.match(strayCheck.output, /test-stray-directive\.ts: unauthorized suppression directive/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

nodeTest("policy rejects a tool version below its floor and accepts later versions", () => {
  const root = createIsolatedPolicyRoot();
  const pkg = join(root, "package.json");
  const check = () => run(["scripts/check-policy.ts", "--root", root]);
  try {
    writeFileSync(
      pkg,
      JSON.stringify({
        devDependencies: {
          oxlint: "1.96.0",
          oxfmt: "0.81.0",
          typescript: "7.0.2",
          "oxc-parser": "0.156.0",
          tsrs: "7.1.0-beta.tsrs5",
        },
      }),
    );
    const belowFloor = check();
    assert.equal(belowFloor.code, 1, belowFloor.output);
    assert.match(belowFloor.output, /tsrs must be pinned at .* or later/);

    writeFileSync(
      pkg,
      JSON.stringify({
        devDependencies: {
          oxlint: "1.96.0",
          oxfmt: "0.81.0",
          typescript: "7.0.2",
          "oxc-parser": "0.156.0",
          tsrs: "7.1.0",
        },
      }),
    );
    const stable = check();
    assert.equal(stable.code, 0, stable.output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

nodeTest("acceptance aggregator runs gates independently and fails when any gate fails", () => {
  const pass = run(["scripts/run-gates.ts", "check:lock", "policy:check"]);
  assert.equal(pass.code, 0, pass.output);
  assert.match(pass.output, /pass: check:lock/);
  assert.match(pass.output, /pass: policy:check/);

  const partial = run(["scripts/run-gates.ts", "nonexistent-gate", "check:lock"]);
  assert.notEqual(partial.code, 0, "a failing gate must fail the aggregate");
  assert.match(partial.output, /fail \(\d+\): nonexistent-gate/);
  assert.match(partial.output, /pass: check:lock/);
});
