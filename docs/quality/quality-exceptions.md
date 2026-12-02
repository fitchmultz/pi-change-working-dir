# Quality exceptions

This repository adopts the [Strict Oxlint and Oxfmt Engineering Standard v5.8](https://fitchhub.com/standards/oxlint-oxfmt/v5.8.md). The active exceptions below use single-rule next-line directives. `npm run policy:check` requires each directive to match the approved file, rule, ID, and count. Oxlint reports unused disables as errors.

## QX-001 — no-param-reassign on host-mutable shared objects

```text
ID and title:
  QX-001 — in-place mutation of host-owned mutable objects at the extension API's documented seams.

Rule, option, or threshold; installed tool versions:
  eslint/no-param-reassign. Oxlint 1.96.0; tsrs 7.1.0-beta.tsrs8.

Scope: files, authorized operations, origins, or bounded pattern:
  cwd-context.ts (2), tool-wrapper.ts (3), test-context.ts (2). Authorized operations: writing
  systemPromptOptions.cwd and systemPromptOptions.sections.cwd during before_agent_start (the host
  documents systemPromptOptions as mutable during the event) — once in the production projector and
  once in the test's own before_agent_start factory; rebinding input.path on admitted tool arguments
  (the admission contract requires in-place argument mutation); and writing workingDirectory/
  workingTarget on the shared per-row render state (ToolRenderContext state is shared renderer
  state by the host's own declaration). The resolve/set channel handlers assign request.result on a
  narrowed local alias, and the delegated-error rewrite targets a catch binding, so neither needs
  this exemption.

Directive selectors/inventory and optional duplication bounds:
  Seven single-rule next-line directives, each tagged QX-001: two in cwd-context.ts, three in
  tool-wrapper.ts, two in test-context.ts. Recorded counts live in scripts/check-policy.ts.

Diagnostic and required contract:
  The checker reports "Assignment to property of function parameter" at each site. Each target object
  is owned by the host and documented as mutable at that seam; no local copy can substitute because
  the host reads the same object (tool arguments are validated in place, render state is shared across
  callbacks, channel results are awaited by the requester).

Best reasonable compliant alternative and demonstrated quality cost:
  Rebuilding copies (spread-then-return, or return-value plumbing instead of mutation) breaks the
  contracts above: the host's tool_call admission validates the mutated event.input object, the
  renderer re-reads ctx.state across renders, and the channel caller awaits the exact request object.
  Aliasing the parameter to a local evades the rule without changing the mutation, which the standard
  forbids as directive laundering.

Chosen adjustment and why its scope is appropriate:
  Per-site next-line directives with the narrowest possible span (the single assignment expression),
  each justified by a named host contract. No rule-level allowance; the rule stays fully active
  everywhere else, including all future code.

Structural comparison or unsafe-type evidence, where applicable:
  Not a structural exception.

Verification commands, relevant tests, and results:
  npm run policy:check (directives exactly as inventoried); npm run typecheck; npm test —
  test-render.ts asserts the rebound input.path and render-state publication, test.ts asserts the
  channel round-trip and journal persistence, test-context.ts asserts the projected system sections.

Retained protection, lost detection, and established assumptions:
  Retained: the rule remains enabled everywhere, flags any new parameter mutation, and the inventory
  count fails policy:check if a directive is copied to a new site. Lost detection: none beyond the
  seven inventoried assignments, each of which mutates a host-owned object by contract.

Review and revisit trigger:
  Any host release that changes these seams (admission mutation, render-state sharing, channel
  results, systemPromptOptions mutability), or any new site that needs the same treatment — which
  requires a new inventory entry and an updated count here.
```

## QX-004 — no-unsafe-type-assertion at host-typing boundaries

```text
ID and title:
  QX-004 — two assertions bridging host API typing that variance rules cannot express.

Rule, option, or threshold; installed tool versions:
  typescript/no-unsafe-type-assertion. Oxlint 1.96.0; tsrs 7.1.0-beta.tsrs8.

Scope: files, authorized operations, origins, or bounded pattern:
  tool-wrapper.ts (2). Authorized operations: (1) the execution context view built with Object.create —
  prototype inheritance is the only mechanism that keeps the host context's live getters while
  overriding cwd, and Object.create's return type is any; (2) the widened definition view inside wrap —
  the native renderers read only their own details fields while the wrapper's receipt fields
  (workingDirectory and friends) are additive and inert to them, but TypeScript's variance rules
  cannot express that the enriched results are acceptable to the native renderResult.

Directive selectors/inventory and optional duplication bounds:
  Two single-rule next-line directives, each tagged QX-004, recorded in scripts/check-policy.ts.

Diagnostic and required contract:
  The checker reports the assertions as unsafe narrowing. Both sites cross boundaries where the
  static types disagree for structural reasons (any-typed factory returns; deferred-generic
  variance), while the runtime objects satisfy both views — verified by the host's own
  wrapToolDefinition, which performs the same widening with any-typed parameters.

Best reasonable compliant alternative and demonstrated quality cost:
  For the context view, spreading the context would snapshot host-owned live state and change
  behavior. For the definition view, no honest construction exists: constructing an
  AgentToolResult<TDetails> from a fresh details literal inside a generic body is unprovable, and
  re-typing every wrapped call site would re-introduce any-typed wrappers the standard forbids.

Chosen adjustment and why its scope is appropriate:
  Two per-site assertions, each immediately documented with the boundary it bridges. No rule-level
  allowance; every other assertion in the repository remains flagged.

Structural comparison or unsafe-type evidence, where applicable:
  The wrapper preserves the native parameter schema (TParams) and render-state contracts exactly;
  only the details type widens by the additive receipt. The delegated write/edit factories return
  concrete details types that the merge reconstructs without assertion (see withWorkingDetails).

Verification commands, relevant tests, and results:
  npm run policy:check; npm run typecheck; npm test — test.ts and test-render.ts assert the
  receipt fields and the native-renderer pass-through end to end, so a mistyped bridge fails tests.

Retained protection, lost detection, and established assumptions:
  Retained: every other type assertion in the repository is still flagged. Lost detection: the two
  bridged sites would not catch a host change that makes the views genuinely incompatible — which
  npm test covers behaviorally instead.

Review and revisit trigger:
  Any host release that re-types Object.create, tool definition generics, or wrapToolDefinition;
  the assertions should be re-examined and ideally removed.
```

## QX-005 — type assertions at test host boundaries

- **Rule and tools:** `typescript/no-unsafe-type-assertion`, Oxlint 1.96.0 and tsrs 7.1.0-beta.tsrs8. The rule reports assertions that narrow a value to a type the checker cannot establish.
- **Scope:** One assertion in `test-host.ts` types a dynamic URL import against the installed SDK declarations. One in `test-bash.ts` narrows the fork's optional background factory after checking the property exists and is callable. Two in `test-render.ts` bridge the native renderer's private preview state and the TUI fixture's single-method stub. One each in `test-paths.ts` and `test.ts` types an `Object.create` context view with an overridden directory.
- **Contract and alternative:** Fixed static imports would prevent the test harness from swapping in the fork's SDK and submodules. Requiring the optional factory in the shared SDK type would prevent the same test from running on official Pi. The native renderer exposes no public preview-error accessor, and constructing the whole TUI just to supply `requestRender` adds a terminal lifecycle that the headless test does not exercise. Spreading the context would stop forwarding its live properties.
- **Remaining protection:** The six assertions are confined to test code. The tests load the selected real SDK, call its tools and renderer, and assert on their outputs. The dynamic host types still assume the selected package is compatible. The callable check does not by itself establish the optional factory's signature, and the renderer test depends on the private preview shape. The background job's JSON output is checked against a schema and no longer needs an assertion.
- **Verification and revisit:** Run `npm run policy:check`, `npm run lint`, `npm run typecheck`, and `npm test` with official Pi and with `PI_PACKAGE_DIR` selecting Fitch Pi. Revisit when a host release changes the relevant declarations or exposes a public preview accessor.

## Retired exceptions

- **QX-002:** The v5.8 five-parameter production limit fits Pi's fixed tool callback signature.
- **QX-003:** The baseline permits explicit `undefined` in call arguments and arrow bodies. The Node and Pi APIs still require values in those slots.
- **QX-006:** Oxlint accepts the four intentional test no-ops with an explanation inside each body.
- **QX-007:** Aliased `node:test` registration is the standard's Section 6.4 runner mapping.
- **QX-008:** The standard now requires `tsrs` as the type-aware backend.
