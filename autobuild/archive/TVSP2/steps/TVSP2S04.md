# TVSP2S04 · Independent review of the client API entry change (apps/client/server/index.ts), K1/K2 and the Fable-owed line

## Outcome

`apps/client/server/index.ts` is the client API's entry; its `start` refuses an unsafe database
role (`assertSafeDbRole('client')`, tenancy.md §4.3): a guard of tenant isolation. TVSP2S03 was
allowed to change exactly this file, behaviour-identical, so that a refused start no longer loads
and builds the whole server first (the cause of a GitHub timeout of `request-path.test.ts`).
`docs/REQUIREMENTS.md` section 12 asks for an independent review of every change to tenant
isolation, sign-in or permissions: you are that reviewer. You did not see the work; judge it only
from the diff, the code and the tests. Fable would have done this review; Fable is paused by the
owner (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"), so it runs on opus at high and
the Fable pass is owed.

**If the file is unchanged** since the plan commit (`git diff $(node autobuild/checks/base.mjs) --
apps/client/server/index.ts` is empty), write the report with `Reviewed: nothing (the entry is
unchanged)`, `Verdict: not needed`, `Fable owed: none` and stop after the checks.

**Otherwise review**, in this order (`autobuild/RULES.md`, "Rules for reviewers", 2):
- the refusal: with an unsafe role the process prints the same message and exits 1 before it
  imports `@erp/server` or builds the app; with the safe role it starts exactly as before (the same
  routes, `brandingColors`, the egress check, `serve`, the shutdown); no path where the app or a
  pool is created before the role is checked, and no path where the check is skipped;
- the module's exports and their meaning for its importers (`packages/server/test/isolation/theme-public.test.ts`,
  `isolation/workspace.test.ts`, `workspace/host.test.ts`, `request-path/one-reporter.test.ts`,
  `tools/rehearse/test/switch.test.ts`, `tools/dev/stack.mjs`, `tools/rehearse/upgrade.mjs`,
  `apps/client/server/hosted.ts` if it imports it): nothing an importer relies on changed;
- errors: a failure while loading the server after a passed check is reported as before.

Fix what you find in `apps/client/server/index.ts`, with a test in `packages/server/test/request-path/`
for each behavioural fix; nothing else. Then:
- `autobuild/FABLE_OWED.md`: add one line at the end in the form the file uses (track TVSP2, step
  TVSP2S04, what Fable was to review: "the client API entry loads the server after the role check
  (apps/client/server/index.ts), tenant isolation", the commits of TVSP2S03 and this step); change
  nothing else in that file.
- `autobuild/reports/TVSP2S04.md`: `Reviewed: <the diff, its commits>`, the findings with their
  severity, `Verdict: <sound | fixed: … | unsound: …>`, `Fable owed: <the line you added>`,
  `Changed product files:` and `Changed sensitive files:` (the entry if you changed it, else `none`),
  `For the chain session:` (or `none`). An unsound change you cannot fix within this file:
  `STATUS: BLOCKED` with what is wrong.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are guarded
for builders and reviewers alike (`autobuild/checks/guards.mjs`), except
`apps/client/server/index.ts`, which this step reviews; after this step's commit it is guarded
again. No package script but `test` and `verify` may change (`autobuild/checks/scripts.mjs`).

## Read

- `git diff $(node autobuild/checks/base.mjs) -- apps/client/server/index.ts` and the file itself
- `packages/server/test/request-path/request-path.test.ts` (section "role safety"),
  `packages/db/src/role-safety.ts` (`assertSafeDbRole`), the importers named above
- Not TVSP2S03's report or its reasoning before you have formed your own verdict.

## Owns

- `apps/client/server/index.ts` (fixes only), tests in `packages/server/test/request-path/`
- `autobuild/FABLE_OWED.md` (one line at the end), `autobuild/reports/TVSP2S04.md`

## Do not change

Everything else: the paths under `protect` for this step in `autobuild/plan.json`.

## Interfaces

- Consumes TVSP2S03's change. After this step the entry is guarded again for every later step.

## Done when

- `node autobuild/checks/report-lines.mjs TVSP2S04 'Reviewed:' 'Verdict:' 'Fable owed:'` passes.
- When the entry changed, `autobuild/FABLE_OWED.md` has your line naming `TVSP2S04` (the gate checks).
- `pnpm typecheck`, `pnpm exec vitest run packages/server/test/request-path` and
  `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate` pass; `node autobuild/checks/guards.mjs` and
  `scripts.mjs` pass.

## Out of scope

- Any other file or test; the speed of anything; the other two tests of TVSP2S03.
