Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI18S18A · Room in the chat script

## Outcome

The script of the website chat does the same in clearly fewer bytes, so that the repairs of S22 and S23 fit under the limit of 15,360, which is never raised.

After S18's review it has 15,358 of 15,360 bytes. S23 (hardening) still adds: a sign that the list has reached its end, and what its attacks bring up.

## Read

- `tools/build/widget.mjs`, `tools/build/test/widget.test.ts`; `packages/inbox-widget-chat/**`; `packages/inbox-widget-client/src/**`; the reports and reviews of S14 and S16 to S18 (what they shortened)

## Owns

- `tools/build/widget.mjs` and `tools/build/test/widget.test.ts`; `packages/inbox-widget-chat/**`; `packages/inbox-widget-client/**` (behaviour and exports stay)

## Do not change

- `GZIP_BUDGET_BYTES`; `packages/server/src/**`; the calls, bodies and answers of the website chat; what the visitor sees, hears and can do, but for the words named below. No feature is taken out.
- `packages/ui/**`, `packages/blocks/**`, `packages/runtime/**`, `shell.tsx`, `connections.tsx`, the settings pages of this track.

## Interfaces

Measured on the script as S18 built it, by the track session, one at a time (gzip level 9), none proven by tests:

1. **A second minifier over esbuild's result**: `minify` of `@swc/core` (already a development dependency of the root; no new package), `compress: { passes: 3, ecma: 2022 }, mangle: { toplevel: true }`: 15,357 to 14,877. It must give the same bytes for the same sources, take no top-level name to the page, add no source map, use no `unsafe` option, and keep the two `credentials: 'omit'`. The metafile check of the inputs stays on esbuild's result.
2. **Short names for the client's own long properties** (esbuild `mangleProps` with an explicit list, or shorter names in the source): 15,357 to 15,164 with 25 names. Never a name that stands in a call's body, an answer, the storage entry, a DOM or browser object. Take it only if it still pays after 1 and stays easy to check.
3. Doubled code between `mount.ts`, `talk.ts`, `attach.ts` and `form.ts`, and in `client.ts`.

Take what pays, the plainest first; a trick that makes the source hard to read for 20 bytes is not worth it. **KW3 ends at 14,850 or less.**

Then give back, where the bytes allow it inside 14,850, the words S18 cut most: a person must understand what happened and what to do. Also said again, as for texts: a file that failed while the panel was closed is announced when it opens (left open by S18's review for want of bytes). At least "Too many. Try again in {time}." says what there is too many of, and "This cannot be sent. At most 2,000 characters." stays as it is.

KW2 (the client alone, `window.VanyreWidget`) keeps its name and members.

## Done when

- `KW3: <n> bytes` in the report, at most 14,850, with a table: what was done, bytes before and after
- **The built script** is what is proven, not only the sources: the tests that load it (`start.test.ts`, `tools/build/test/widget.test.ts`) also run through a whole conversation on the fake server with the built bytes: start form, message, answer, reload with the stored session, a file, a refused message, a 429 wait. What they lacked is added
- A case proves that the page gets no new global and that the built-ins stay as they were, with the final bytes
- Seen once in Chromium with the built script under a strict policy (`default-src 'none'`, Trusted Types), at 1280 and 390 px; the browser is stopped
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` and `Rows built:` lines

## Working notes

- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests while you work. Then the plan's checks that verify does not
  contain (build, browser, report lines). Last, once nothing will change any more, one `pnpm verify > .tmp/TUI18S18A-verify.log 2>&1` as a background command.
  Wait for its end without polling, and read only its `verify:` lines and failures: 1,400 to 2,500 s here, alone (4 cores: no browser suite, KPI or other
  test run beside it). Then the report line `Verify: exit 0 in <seconds> s`; the gate does not repeat this run.
- Never a raised limit, a retry, a skipped or loosened test: repair the cause. One exception: a red test in a file this step neither changed nor affects may
  be run once more, alone, and is named in the report with its message; when it is green, the full verify runs once more for its line. Red a second time:
  `STATUS: BLOCKED` with its name. It is never repaired, skipped or loosened here. (Known flaky tests: `autobuild/specs/TUI18/KNOWN_FLAKY.md`.)
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make is one line `- TUI18S18A: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you write only
  `autobuild/reports/TUI18S18A.md` (first line `STATUS: DONE`) and what "Owns" names. The report has a line `Rows built: <rows of autobuild/UI_DEFERRED.md by track, step and title>` or `Rows built: none`.
- Stop every server you start; kill no program you did not start. No real name, address or key in any file.
- Builder and reviewer (board order 143): in every test file of this step each `page.`, `locator.` and `expect(locator)` statement, each `fc.assert` of an
  async property and every other promise is awaited or returned. `pnpm lint` refuses a test promise that is neither (`noFloatingPromises`, `docs/HOWTO.md`), but it does
  not see Playwright's own (`page.goto`, `expect(locator)`): without `await` they pass the lint, prove nothing and stay green.
- Builder: before the full verify, plant 10 to 20 faults of your own, one at a time, in what this step built (in S07 and S08 the reviewers found 12 each that no test caught:
  a state lost on a change of tab, a stale version, a sign that stays too long). Each needs a test that fails; take every fault out again and name them in the report.
- Reviewer: run the plan's checks and the tests of the changed files; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- Reviewer (board order 231): run this step's own tests and **try to break them**: plant at least one fault in the step's code that a test must catch, see it fail, take it out
  again (`git diff` shows it gone), and name it. A fault no test catches is a missing test: write it. Follow each new or changed function, procedure, field or export to **all**
  its callers and readers. The report ends with two lists: **Ran** (each command and its result) and **Read** (the files). A review that ran nothing does not count.

## Out of scope

- New functions of the chat; serving the script (S19).
