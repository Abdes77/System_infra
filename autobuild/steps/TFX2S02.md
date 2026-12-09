# TFX2S02 · Tenant-host workspace tests: search beforeAll, F-14 logo only and the support sign-in audit case made deterministic

## Outcome

Three tests of `packages/server` that timed out at random in full runs (seen by track TFX1,
9 December 2026, `autobuild/archive/TFX1/reports/TFX1S04.md` and `TFX1S05.md`) pass every time,
because what they raced against is found and removed (QFX2.1): each failure was made to show on
the old code, the cause is named, and each file passes 20 runs in a row while the rest of the
whole vitest suite runs beside it. Report keys:

1. `search`: `packages/server/test/search/search.test.ts`, its top-level `beforeAll` (line 119):
   "Hook timed out in 10000ms". It builds two CRM workspaces, then grants, a config version and
   two role changes.
2. `f14`: `packages/server/test/security/F-14-logo-only.test.ts`, both cases ("F-14: a file of
   kind 'attachment' answers 404 …" and "F-14: a file of kind 'app_icon' answers 200 …"): "Test
   timed out in 5000ms". Each builds a CRM workspace in its body.
3. `support-audit`: `packages/server/test/support/support-signin.test.ts`, describe "a change
   made in a support session", case "is audited with the user and the staff member" (line 259):
   timed out. It builds a CRM workspace in its body. This is the support sign-in audit case of the
   spec (it lives on the tenant host, not in `packages/server-admin`).

Alone each workspace takes about 0.5 s; the three time out only late in a full run.

**The shared lead, to confirm, not to assume.** All three spend their limit in `crmWorkspace()`
(`packages/server/test/procedures/support.ts` line 90), which about fifty test files call:

- five `signInAs` (`packages/server/src/testing.ts` line 167), each calling `readFakeInbox`
  (`packages/server/src/adapters/email.ts` line 188) twice, and `readFakeInbox` reads and parses
  **every** file of the shared fake inbox `.tmp/inbox` to find one address. The inbox is pruned
  only of files older than five minutes, at the start of a run (`pruneFakeInbox`,
  `tools/db/global-setup.mjs`), so it grows through a full run (about 160 files after the first
  minute of the suite; thousands by its end), and each workspace's cost grows with it;
- `seedTemplate` (`tools/seed/templates.mjs` line 72) takes one advisory lock per template key
  and parses the template's config under it, so every file's workspace queues behind the others;
- `seedTenant`: a test tenant, users, an organization, members.

Measure first (time each part under load, count the inbox files at the time; temporary
instrumentation, removed afterwards), then repair what is slow by its cause.

**How.**

- **`main` first (read only).** `git fetch origin main`, then
  `git log --oneline HEAD..origin/main -- packages/server/test/search packages/server/test/security/F-14-logo-only.test.ts packages/server/test/support packages/server/test/procedures/support.ts packages/server/src/testing.ts packages/server/src/adapters/email.ts tools/seed/templates.mjs`.
  If `main` changed these files, build on that change and say what it did; do not merge `main`.
- **Reproduce on the old code, under load**, each key (the proof stops at the first failure):
  `node autobuild/steps/tfx2-proof.mjs proof search-old --runs 100 --load -- pnpm test packages/server/test/search/search.test.ts`
  (names `f14-old`, `support-audit-old` for the other files). The load is lightest in its first
  minute, so also try an aid that only strengthens the condition the cause depends on (for the
  inbox lead: a few thousand fresh messages of other addresses in `.tmp/inbox`, in the format
  `sendEmail` writes; for the lock lead: other processes holding the seed lock in turn), and
  remove the aid afterwards. Long commands run in the background.
- **Not reproduced:** if neither 100 runs under load nor such an aid shows the failure, write
  `Reproduced <key>: no` and the `Not reproduced <key>:` line, and leave that test file as it is.
- **Repair the cause**, where it is: a reader that does not grow with other files' mail, a seed
  that does not hold everyone up when the template is already seeded, a helper that does less
  work per workspace. Each file keeps tenants of its own (tests of isolation and permissions rely
  on it); never share a workspace between files. **The fake inbox files, their folder and their
  format stay as they are**: `e2e/helpers.ts`, `e2e/ui.ts`, `tools/dev/stack.mjs` and
  `tools/rehearse/*.mjs` read them (the check `pnpm test:e2e e2e/support.spec.ts e2e/members.spec.ts`
  proves the browser side still signs in).
- **Not allowed** (`tfx2-proof.mjs loosen` and `kept` refuse them): a longer limit (a `timeout`
  option, a numeric limit argument, a vitest setting), `setTimeout` or a sleep, `retry`, `skip`,
  `todo`, a removed case, title or `expect`, an added weak matcher in these three files, and
  moving a workspace from a case body (5 s) into a hook (10 s) to gain time; in `src` and
  `tools`, a sleep, a delay, a retry or a statement or lock timeout. **Waiting in vitest:**
  await the promise of the event; if polling is unavoidable, `vi.waitFor(fn)` or `expect.poll(fn)`
  with their defaults only.
- **A product bug** is repaired in the product with a test and named in the report. A change to
  sign-in, permissions or tenant-isolation code (`packages/server/src/auth`, `middleware`,
  `routes/handoff.ts`, `routes/files.ts`, `context.ts`, `staff-access.ts`, `packages/db/src`,
  `packages/permissions/src`, `packages/records/src`) must be named in the report: the review of
  this step is then the independent review of `docs/REQUIREMENTS.md` section 12, and K1 and K2
  run again (the checks).
- Rule 14 of `autobuild/RULES.md` (existing code first): no generic code is expected; add no
  dependency, and say so in the report.

## Read

- The three test files (the named cases and hooks); `packages/server/test/procedures/support.ts` lines 85 to 135
- `packages/server/src/testing.ts` lines 125 to 190; `packages/server/src/adapters/email.ts` lines 80 to 90 and 180 to 215
- `tools/seed/templates.mjs` lines 60 to 120; `tools/db/global-setup.mjs` lines 1 to 45
- `autobuild/steps/tfx2-proof.mjs` lines 1 to 30 (how the proofs and guards work)

## Owns

- The three test files, `packages/server/test/procedures/support.ts` and other helpers under
  `packages/server/test/**` (not `test/contract/**`)
- `packages/server/src/testing.ts`, `packages/server/src/adapters/email.ts` (the fake inbox
  reader), `tools/seed/templates.mjs`, `tools/db/global-setup.mjs`, with tests
- For a real product bug only: `packages/server/src/**`, `packages/db/src/testing.ts`,
  `packages/records/src/**`, `packages/permissions/src/**`, `tools/search/**`, with a test
- `docs/DECISIONS.md`: lines `- TFX2S02: …` at the very end, one per choice you made

## Do not change

- Config and environment files, `autobuild/steps/tfx2-proof.mjs`; frozen contract files;
  migrations; `e2e/**`; `packages/server-admin/**`, `packages/db/test/queue-tables.test.ts` and
  `packages/formula/**` (TFX2S01 and TFX2S03); the shared documents; no new screen (rule 16).

## Interfaces

- Consumes and keeps: `crmWorkspace(plan?)`, `signInAs(email, host)`, `seedTenant(input)`,
  `readFakeInbox(to)`, `seedTemplate(conn, actor, folder)`; their signatures and results stay.
- Provides: for TFX2S05, in your report, one sentence per key on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- Each key: the failure shown on the old code (command, runs, failures, message), or not
  reproduced in 100 runs under load and the test file left unchanged.
- `node autobuild/steps/tfx2-proof.mjs proof search --load -- pnpm test packages/server/test/search/search.test.ts`,
  `… proof f14 --load -- pnpm test packages/server/test/security/F-14-logo-only.test.ts` and
  `… proof support-audit --load -- pnpm test packages/server/test/support/support-signin.test.ts`
  each print `20 runs in a row passed under load`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S02 && … loosen TFX2S02 && … kept TFX2S02 && … report TFX2S02` exits 0.
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm test:e2e e2e/support.spec.ts e2e/members.spec.ts` exit 0.
- `autobuild/reports/TFX2S02.md` has, for each key `search`, `f14`, `support-audit`, lines that
  start exactly so: `Reproduced <key>: natural|forced|no`, `Cause <key>: <one sentence>` (when
  reproduced), `Product bug <key>: yes, <what and where>|no`, `Proof <key>: <the proof's summary
  line>`, `Not reproduced <key>: <command with --runs 100 --load>, <what it printed>` (when `no`);
  plus `Generalises: yes|no`, the timings you measured, what `main` did, and whether sign-in,
  permissions or isolation code changed.

## For the reviewer

You did not see this work. Put the old version of each changed file back
(`git show <step base>:<file> > <file>`; the base is the parent of the commit `TFX2S02: …`), run
the reproduction the report gives and confirm it fails as the report says; restore the step's
version; run one 20-run proof above once more. Judge each change: does it remove the cause, or
only buy time? If sign-in, permissions or isolation code changed, review it as the independent
review of `docs/REQUIREMENTS.md` section 12 and say so in your report.

## Out of scope

- The tests of TFX2S01 and TFX2S03; any other flaky test (name it for the chain session).
