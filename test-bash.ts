/** Native CLI Bash integration: PI_PACKAGE_DIR=/path/to/pi/packages/coding-agent node test-bash.ts */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { crc32, deflateSync } from "node:zlib";
import type { BashOperations, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { Check } from "typebox/value";

type OutputCallbacks = {
  onData: (data: Buffer, source: "stdout" | "stderr") => void;
  onEnd?: (source: "stdout" | "stderr") => void;
};

import { host } from "./test-host.ts";
const {
  createAgentSession,
  createBashToolDefinition,
  createLocalBashOperations,
  defineTool,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
} = host;
function backgroundCommandFactory(value: object): (() => ExtensionFactory) | undefined {
  if (!("createBackgroundCommandExtension" in value)) {
    return undefined;
  }
  const candidate: unknown = value.createBackgroundCommandExtension;
  return typeof candidate === "function"
    ? // oxlint-disable-next-line no-unsafe-type-assertion -- QX-005: the probe narrows an unknown export to its callable shape.
      (candidate as () => ExtensionFactory)
    : undefined;
}
const backgroundFactory = backgroundCommandFactory(host);

function widePngBytes(width: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const tag = Buffer.from(type, "ascii");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
    return Buffer.concat([length, tag, data, checksum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const scanline = Buffer.alloc(1 + width, 0);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(scanline)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "cwd-bash-")));
const origin = join(root, "origin");
const target = join(root, "worktree's directory");
const alternate = join(root, "alternate");
const agentDir = join(root, "agent");
for (const dir of [origin, target, alternate, agentDir]) {
  mkdirSync(dir);
}
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
const previousFetch = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error("Bash integration tests must not make network requests");
};
const shellPath = join(root, "configured-shell");
writeFileSync(shellPath, '#!/bin/sh\nexport CWD_TEST_SHELL=kept\nexec /bin/bash "$@"\n', {
  mode: 0o700,
});
writeFileSync(
  join(agentDir, "settings.json"),
  JSON.stringify({ shellPath, shellCommandPrefix: "export CWD_TEST_PREFIX=global" }),
);
mkdirSync(join(origin, ".pi"));
const projectSettings = join(origin, ".pi", "settings.json");
const savePrefix = (label: string) =>
  writeFileSync(
    projectSettings,
    JSON.stringify({
      shellCommandPrefix: `export CWD_TEST_PREFIX="${label}:$(pwd -P)"`,
    }),
  );
savePrefix("project");
const settingsManager = SettingsManager.create(origin, agentDir);
let userOperations: BashOperations | undefined;
const loaderOptions = {
  cwd: origin,
  agentDir,
  settingsManager,
  additionalExtensionPaths: [join(process.cwd(), "index.ts")],
  noExtensions: true,
  noSkills: true,
  noPromptTemplates: true,
  noThemes: true,
  noContextFiles: true,
};
const loader = new DefaultResourceLoader({
  ...loaderOptions,
  extensionFactories: [
    (pi) => {
      pi.on("user_bash", () => (userOperations ? { operations: userOperations } : undefined));
    },
    ...(backgroundFactory ? [backgroundFactory()] : []),
  ],
});

try {
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  console.log("Bash cwd routing: public native factory and user_bash operations");
  const sessionManager = SessionManager.create(origin, join(root, "sessions"));
  const { session } = await createAgentSession({
    cwd: origin,
    agentDir,
    settingsManager,
    sessionManager,
    resourceLoader: loader,
  });
  try {
    await session.bindExtensions({ onError: (error) => assert.fail(error.error) });
    const execute = async (toolName: string, input: Record<string, unknown>) => {
      const originalCommand = input.command;
      const result = await session.extensionRunner.emitToolCall({
        type: "tool_call",
        toolCallId: "test",
        toolName,
        input,
      });
      assert.ok(result?.block !== true, result?.reason);
      if (toolName === "bash") {
        assert.equal(input.command, originalCommand, "native routing needs no cd prefix");
      }
      const tool = session.agent.state.tools.find((candidate) => candidate.name === toolName);
      assert.ok(tool, `${toolName} is active`);
      const output = await tool.execute("test", input);
      return output.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .trim();
    };
    const command = 'printf "%s\\n" "$PWD" "$CWD_TEST_SHELL" "$CWD_TEST_PREFIX" "$PI_SESSION_ID"';
    assert.equal(
      await execute("bash", { command }),
      `${origin}\nkept\nproject:${origin}\n${session.sessionId}`,
    );
    assert.equal(
      await execute("bash", { command: 'printf "%s"', path: "/definitely/not/here" }),
      "(no output)",
      "a stray path argument on a shell tool is ignored, not resolved",
    );
    await execute("change_dir", { path: target });
    assert.equal(
      await execute("bash", { command }),
      `${target}\nkept\nproject:${target}\n${session.sessionId}`,
    );
    if (backgroundFactory) {
      const backgroundJob = Type.Object({
        id: Type.String(),
        cwd: Type.String(),
        status: Type.String(),
        logFile: Type.String(),
        exitCode: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
      });
      type BackgroundJob = Static<typeof backgroundJob>;
      const jobRecord = (output: string): BackgroundJob => {
        const value: unknown = JSON.parse(output);
        assert.ok(Check(backgroundJob, value), `Invalid background job: ${output}`);
        return value;
      };
      const awaitCompletion = async (id: string): Promise<BackgroundJob> => {
        let job = jobRecord(await execute("background_command", { action: "status", id }));
        for (let attempt = 0; ["starting", "running"].includes(job.status); attempt += 1) {
          if (attempt === 100) {
            assert.fail(`background job ${id} did not finish`);
          }
          await delay(20);
          job = jobRecord(await execute("background_command", { action: "status", id }));
        }
        return job;
      };
      let unsubscribeWakeup: (() => void) | undefined;
      const wakeupStarted = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          unsubscribeWakeup?.();
          reject(new Error("Timed out waiting for background_command completion wakeup"));
        }, 5000);
        unsubscribeWakeup = session.subscribe((event) => {
          if (event.type === "agent_start") {
            clearTimeout(timer);
            unsubscribeWakeup?.();
            resolve();
          }
        });
      });
      const started = jobRecord(
        await execute("background_command", {
          action: "start",
          command: "sleep 0.1; pwd -P",
          timeout: 5,
        }),
      );
      try {
        assert.equal(
          started.cwd,
          target,
          "the real background caller captures the selected directory",
        );
        await execute("change_dir", { path: alternate });
        const job = await awaitCompletion(started.id);
        assert.equal(job.status, "succeeded");
        assert.equal(job.exitCode, 0);
        assert.equal(
          readFileSync(job.logFile, "utf8").trim(),
          target,
          "the real child executes in the captured directory after selection changes",
        );
      } finally {
        const cancelled = jobRecord(
          await execute("background_command", { action: "cancel", id: started.id }),
        );
        assert.ok(
          !["starting", "running"].includes(cancelled.status),
          "the owned job is terminal before fixture cleanup",
        );
        await execute("change_dir", { path: target });
      }
      try {
        await wakeupStarted;
      } finally {
        unsubscribeWakeup?.();
        await session.abort();
      }
      console.log(
        "ok: real host background child captures selected cwd and completes without a leaked job",
      );
    } else {
      console.log(
        "Background selected-cwd proof unattempted: the selected host does not export its background_command factory.",
      );
    }

    // Reload refreshes file settings and restores the branch's selected cwd.
    savePrefix("reloaded");
    await session.reload();
    assert.equal(
      await execute("bash", { command }),
      `${target}\nkept\nreloaded:${target}\n${session.sessionId}`,
    );
    const definition = session.getToolDefinition("bash");
    const bashRegistration = session.getAllTools().find((candidate) => candidate.name === "bash");
    assert.ok(bashRegistration, "bash is registered");
    const source = bashRegistration.sourceInfo;
    assert.equal(
      source.path,
      join(process.cwd(), "index.ts"),
      "default Bash uses a snapshot-aware native factory wrapper",
    );
    rmSync(join(origin, ".pi"), { recursive: true });
    rmdirSync(origin);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await execute("change_dir", { path: target });
      assert.equal(
        await execute("bash", { command }),
        `${target}\nkept\nreloaded:${target}\n${session.sessionId}`,
      );
    }
    assert.equal(session.getToolDefinition("bash"), definition);
    assert.equal(sessionManager.getCwd(), origin);
    assert.equal(existsSync(origin), false);

    // Native streaming/cancellation and exit errors still work after origin removal.
    const bash = session.agent.state.tools.find((candidate) => candidate.name === "bash");
    assert.ok(bash, "bash is active");
    const controller = new AbortController();
    await assert.rejects(
      () =>
        bash.execute(
          "cancel",
          { command: "printf ready; sleep 30", timeout: 5 },
          controller.signal,
          (update) => {
            if (
              update.content.some((block) => block.type === "text" && block.text.includes("ready"))
            ) {
              controller.abort();
            }
          },
        ),
      /ready[\s\S]*Command aborted/,
    );
    const failed = await bash.execute("exit", {
      command: "printf stdout; printf stderr >&2; exit 7",
    });
    assert.equal(failed.isError, true);
    const failedText = failed.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n");
    assert.match(failedText, /stdout/);
    assert.match(failedText, /stderr/);
    assert.match(failedText, /Command exited with code 7/);
    assert.partialDeepStrictEqual(failed.structuredContent, { exit_code: 7, truncated: false });

    // Public user_bash keeps first-handler ordering; later custom operations do not replace it.
    const userCommand = 'printf "%s\\n" "$PWD" "$CWD_TEST_SHELL" "$CWD_TEST_PREFIX"';
    const runUserBash = async () => {
      const selected = await session.extensionRunner.emitUserBash({
        type: "user_bash",
        command: userCommand,
        cwd: origin,
        excludeFromContext: true,
      });
      assert.ok(!selected?.result);
      return (
        await session.executeBash(userCommand, undefined, {
          excludeFromContext: true,
          ...(selected?.operations === undefined ? {} : { operations: selected.operations }),
        })
      ).output.trim();
    };
    assert.equal(await runUserBash(), `${target}\nkept\nreloaded:${target}`);
    let customCalls = 0;
    const local = createLocalBashOperations({ shellPath });
    userOperations = {
      exec(cmd, cwd, options) {
        customCalls += 1;
        assert.equal(cwd, target);
        return local.exec(cmd, cwd, options);
      },
    };
    assert.equal(await runUserBash(), `${target}\nkept\nreloaded:${target}`);
    assert.equal(customCalls, 0);
    userOperations = undefined;

    // A missing effective cwd still fails; changing to an existing directory recovers.
    rmdirSync(target);
    await assert.rejects(
      () => execute("bash", { command: "pwd -P" }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.ok(error.message.includes(target), error.message);
        return true;
      },
    );
    await assert.rejects(
      () => execute("write", { path: "result.txt", content: "must not recreate the worktree" }),
      /Working directory unavailable/,
    );
    assert.equal(existsSync(target), false);
    await execute("change_dir", { path: alternate });
    assert.equal(
      await execute("bash", { command }),
      `${alternate}\nkept\nreloaded:${alternate}\n${session.sessionId}`,
    );
    assert.equal(await runUserBash(), `${alternate}\nkept\nreloaded:${alternate}`);

    console.log(
      "ok: native CLI Bash preserves file settings/reload, deleted-origin routing, streaming/abort, user Bash and cwd recovery",
    );
  } finally {
    await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    session.dispose();
  }

  // Already configured extension and SDK customTools executors must never be replaced.
  for (const owner of ["extension", "sdk"] as const) {
    let calls = 0;
    const custom = defineTool(
      createBashToolDefinition(alternate, {
        operations: {
          async exec(command, _cwd, { onData, onEnd }: OutputCallbacks) {
            calls++;
            onData(Buffer.from(command), "stdout");
            onEnd?.("stdout");
            onEnd?.("stderr");
            return { exitCode: 0 };
          },
        },
      }),
    );
    const customUser: BashOperations = {
      async exec(_command, cwd, { onData, onEnd }: OutputCallbacks) {
        assert.equal(cwd, alternate);
        onData(Buffer.from("custom-user"), "stdout");
        onEnd?.("stdout");
        onEnd?.("stderr");
        return { exitCode: 0 };
      },
    };
    const customLoader = new DefaultResourceLoader({
      ...loaderOptions,
      cwd: alternate,
      extensionFactories: [
        (pi) => {
          if (owner === "extension") {
            pi.registerTool(custom);
          }
          pi.on("user_bash", () => ({ operations: customUser }));
        },
      ],
      // Put the custom executor first, before CWD's first-handler-wins user fallback.
      extensionsOverride: (loaded) => ({ ...loaded, extensions: [...loaded.extensions].reverse() }),
    });
    await customLoader.reload();
    assert.deepEqual(customLoader.getExtensions().errors, []);
    const { session: ownerSession } = await createAgentSession({
      cwd: alternate,
      agentDir,
      settingsManager,
      resourceLoader: customLoader,
      sessionManager: SessionManager.inMemory(alternate),
      ...(owner === "sdk" ? { customTools: [custom] } : {}),
    });
    try {
      await ownerSession.bindExtensions({ onError: (error) => assert.fail(error.error) });
      assert.equal(ownerSession.getToolDefinition("bash"), custom);
      const changeDirDef = ownerSession.agent.state.tools.find(
        (candidate) => candidate.name === "change_dir",
      );
      assert.ok(changeDirDef, "change_dir is active");
      await changeDirDef.execute("change", { path: root });
      const input = { command: "custom-owned" };
      await ownerSession.extensionRunner.emitToolCall({
        type: "tool_call",
        toolCallId: "custom",
        toolName: "bash",
        input,
      });
      assert.equal(
        input.command,
        "custom-owned",
        "custom executors own their operation-directory integration",
      );
      const bashDef = ownerSession.agent.state.tools.find((candidate) => candidate.name === "bash");
      assert.ok(bashDef, "bash is active");
      const result = await bashDef.execute("custom", input);
      assert.equal(result.content[0]?.type === "text" && result.content[0].text, input.command);
      assert.equal(calls, 1);
      const selected = await ownerSession.extensionRunner.emitUserBash({
        type: "user_bash",
        command: "custom-user",
        cwd: alternate,
        excludeFromContext: true,
      });
      assert.ok(selected, "the earlier user executor was retained");
      assert.equal(selected.operations, customUser);
      assert.equal(
        (
          await ownerSession.executeBash("custom-user", undefined, {
            operations: selected.operations,
            excludeFromContext: true,
          })
        ).output,
        "custom-user",
      );
      assert.equal(ownerSession.getToolDefinition("bash"), custom);
      console.log(`ok: ${owner}-owned Bash and earlier user executor retained`);
    } finally {
      await ownerSession.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
      ownerSession.dispose();
    }
  }
  // Selecting another directory must not grant trust to either project's settings.
  const untrustedOrigin = join(root, "untrusted-origin");
  for (const directory of [untrustedOrigin, alternate]) {
    mkdirSync(join(directory, ".pi"), { recursive: true });
  }
  writeFileSync(
    join(untrustedOrigin, ".pi/settings.json"),
    JSON.stringify({ shellCommandPrefix: "export CWD_TEST_PREFIX=UNTRUSTED_ORIGIN" }),
  );
  writeFileSync(
    join(alternate, ".pi/settings.json"),
    JSON.stringify({ shellCommandPrefix: "export CWD_TEST_PREFIX=SELECTED_PROJECT" }),
  );
  const untrustedSettings = SettingsManager.create(untrustedOrigin, agentDir, {
    projectTrusted: false,
  });
  const untrustedLoader = new DefaultResourceLoader({
    ...loaderOptions,
    cwd: untrustedOrigin,
    settingsManager: untrustedSettings,
  });
  await untrustedLoader.reload({ resolveProjectTrust: async () => false });
  assert.deepEqual(untrustedLoader.getExtensions().errors, []);
  const untrusted = await createAgentSession({
    cwd: untrustedOrigin,
    agentDir,
    settingsManager: untrustedSettings,
    resourceLoader: untrustedLoader,
    sessionManager: SessionManager.inMemory(untrustedOrigin),
  });
  try {
    await untrusted.session.bindExtensions({
      mode: "print",
      onError: (error) => assert.fail(error.error),
    });
    const context = untrusted.session.extensionRunner.createToolContext("trust", undefined);
    const untrustedChangeDir = untrusted.session.getToolDefinition("change_dir");
    assert.ok(untrustedChangeDir, "change_dir is registered");
    await untrustedChangeDir.execute("select", { path: alternate }, undefined, undefined, context);
    const untrustedBash = untrusted.session.getToolDefinition("bash");
    assert.ok(untrustedBash, "bash is registered");
    const result = await untrustedBash.execute(
      "trust",
      { command: 'printf "%s\\n" "$PWD" "$CWD_TEST_PREFIX"' },
      undefined,
      undefined,
      context,
    );
    assert.equal(
      result.content[0]?.type === "text" && result.content[0].text.trim(),
      `${alternate}\nglobal`,
    );
    assert.equal(context.isProjectTrusted(), false);
  } finally {
    untrusted.session.dispose();
  }

  // Session in-memory settings and custom agentDir settings override PI_CODING_AGENT_DIR on disk.
  const memTarget = join(root, "in-memory-target");
  mkdirSync(memTarget);
  const inMemoryShell = join(root, "in-memory-shell");
  writeFileSync(
    inMemoryShell,
    '#!/bin/sh\nexport CWD_TEST_SHELL=in-memory\nexec /bin/bash "$@"\n',
    {
      mode: 0o700,
    },
  );
  const widePng = widePngBytes(2500);
  writeFileSync(join(alternate, "wide.png"), widePng);
  const inMemorySettings = SettingsManager.inMemory({
    shellPath: inMemoryShell,
    shellCommandPrefix: "export CWD_TEST_PREFIX=in-memory",
    images: { autoResize: false },
  });
  const inMemoryLoader = new DefaultResourceLoader({
    ...loaderOptions,
    cwd: alternate,
    settingsManager: inMemorySettings,
  });
  await inMemoryLoader.reload();
  assert.deepEqual(inMemoryLoader.getExtensions().errors, []);
  const inMemorySession = await createAgentSession({
    cwd: alternate,
    agentDir: join(root, "unused-agent-dir"),
    settingsManager: inMemorySettings,
    resourceLoader: inMemoryLoader,
    sessionManager: SessionManager.inMemory(alternate),
  });
  try {
    await inMemorySession.session.bindExtensions({
      mode: "print",
      onError: (error) => assert.fail(error.error),
    });
    const context = inMemorySession.session.extensionRunner.createToolContext(
      "in-memory",
      undefined,
    );
    const memChangeDir = inMemorySession.session.getToolDefinition("change_dir");
    const memBash = inMemorySession.session.getToolDefinition("bash");
    const memRead = inMemorySession.session.getToolDefinition("read");
    assert.ok(memChangeDir && memBash && memRead, "wrapped tools are registered");
    await memChangeDir.execute("select-target", { path: memTarget }, undefined, undefined, context);
    const bashInput = { command: 'printf "%s\\n" "$PWD" "$CWD_TEST_SHELL" "$CWD_TEST_PREFIX"' };
    await inMemorySession.session.extensionRunner.emitToolCall({
      type: "tool_call",
      toolCallId: "mem-bash",
      toolName: "bash",
      input: bashInput,
    });
    const bashOut = await memBash.execute("mem-bash", bashInput, undefined, undefined, context);
    assert.equal(
      bashOut.content[0]?.type === "text" && bashOut.content[0].text.trim(),
      `${memTarget}\nin-memory\nin-memory`,
    );
    const userBashHook = await inMemorySession.session.extensionRunner.emitUserBash({
      type: "user_bash",
      command: 'printf "%s\\n" "$PWD" "$CWD_TEST_SHELL"',
      cwd: alternate,
      excludeFromContext: true,
    });
    assert.ok(userBashHook?.operations, "user_bash operations rebound to selected directory");
    const userBashOut = await inMemorySession.session.executeBash(
      'printf "%s\\n" "$PWD" "$CWD_TEST_SHELL"',
      undefined,
      { operations: userBashHook.operations, excludeFromContext: true },
    );
    assert.equal(userBashOut.output.trim(), `${memTarget}\nin-memory`);
    const readInput: Record<string, unknown> = { path: join(alternate, "wide.png") };
    await inMemorySession.session.extensionRunner.emitToolCall({
      type: "tool_call",
      toolCallId: "mem-read",
      toolName: "read",
      input: readInput,
    });
    const readOut = await memRead.execute(
      "mem-read",
      { path: join(alternate, "wide.png") },
      undefined,
      undefined,
      context,
    );
    const imageBlock = readOut.content.find((block) => block.type === "image");
    assert.ok(imageBlock, "image block returned");
    assert.equal(
      imageBlock.data,
      widePng.toString("base64"),
      "images.autoResize: false from pi.getSettings() keeps the original PNG bytes",
    );
    console.log(
      "ok: pi.getSettings() honors in-memory shellPath, shellCommandPrefix, and images.autoResize",
    );
  } finally {
    inMemorySession.session.dispose();
  }

  const customAgentDir = join(root, "custom-agent-dir");
  mkdirSync(customAgentDir);
  const customShell = join(root, "custom-agent-shell");
  writeFileSync(
    customShell,
    '#!/bin/sh\nexport CWD_TEST_SHELL=custom-agent\nexec /bin/bash "$@"\n',
    { mode: 0o700 },
  );
  writeFileSync(
    join(customAgentDir, "settings.json"),
    JSON.stringify({
      shellPath: customShell,
      shellCommandPrefix: "export CWD_TEST_PREFIX=custom-agent",
    }),
  );
  const customOrigin = join(root, "custom-agent-origin");
  mkdirSync(customOrigin);
  const customSettings = SettingsManager.create(customOrigin, customAgentDir);
  const customLoader = new DefaultResourceLoader({
    ...loaderOptions,
    cwd: customOrigin,
    agentDir: customAgentDir,
    settingsManager: customSettings,
  });
  await customLoader.reload();
  assert.deepEqual(customLoader.getExtensions().errors, []);
  const customSession = await createAgentSession({
    cwd: customOrigin,
    agentDir: customAgentDir,
    settingsManager: customSettings,
    resourceLoader: customLoader,
    sessionManager: SessionManager.inMemory(customOrigin),
  });
  try {
    await customSession.session.bindExtensions({
      mode: "print",
      onError: (error) => assert.fail(error.error),
    });
    const context = customSession.session.extensionRunner.createToolContext(
      "custom-agent",
      undefined,
    );
    const customBash = customSession.session.getToolDefinition("bash");
    assert.ok(customBash, "bash is registered");
    const bashInput = { command: 'printf "%s\\n" "$CWD_TEST_SHELL" "$CWD_TEST_PREFIX"' };
    await customSession.session.extensionRunner.emitToolCall({
      type: "tool_call",
      toolCallId: "custom-agent-bash",
      toolName: "bash",
      input: bashInput,
    });
    const bashOut = await customBash.execute(
      "custom-agent-bash",
      bashInput,
      undefined,
      undefined,
      context,
    );
    assert.equal(
      bashOut.content[0]?.type === "text" && bashOut.content[0].text.trim(),
      "custom-agent\ncustom-agent",
    );
    console.log("ok: pi.getSettings() honors custom agentDir settings");
  } finally {
    customSession.session.dispose();
  }
} finally {
  globalThis.fetch = previousFetch;
  if (previousAgentDir === undefined) {
    delete process.env.PI_CODING_AGENT_DIR;
  } else {
    process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  }
  rmSync(root, { recursive: true, force: true });
}
