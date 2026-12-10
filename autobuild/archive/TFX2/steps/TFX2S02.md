# TFX2S02 · Tenant-host workspace tests: search beforeAll, F-14 logo only and the support sign-in audit case made deterministic

## Outcome

Three tests of `packages/server` that timed out at random in full runs (TFX1, 9 December 2026,
`autobuild/archive/TFX1/reports/TFX1S04.md`, `TFX1S05.md`) pass every time, because what they
raced against is removed (QFX2.1): each failure shown on the old code, the cause named, each file
passing the proof under the load of the rest of the vitest suite. Report keys:

1. `search`: `packages/server/test/search/search.test.ts`, top-level `beforeAll` (line 119):
   "Hook timed out in 10000ms". Two CRM workspaces, grants, a config version, two role changes.
2. `f14`: `packages/server/test/security/F-14-logo-only.test.ts`, both cases ("F-14: a file of
   kind 'attachment' answers 404 …", "F-14: a file of kind 'app_icon' answers 200 …"): "Test timed
   out in 5000ms". Each builds a CRM workspace in its body.
3. `support-audit`: `packages/server/test/support/support-signin.test.ts`, describe "a change
   made in a support session", case "is audited with the user and the staff member" (line 259):
   timed out. A CRM workspace in its body (the spec's support sign-in audit case, on the tenant host).

Alone a workspace takes about 0.5 s. Another case of these files failing under a proof is this
step's too, with its own lines (key: the file's key plus `-other`).

**The shared lead, to confirm, not to assume.** All three spend their limit in `crmWorkspace()`
(`packages/server/test/procedures/support.ts` line 90), which about fifty test files call:

- five `signInAs` (`packages/server/src/testing.ts` line 167), each calling `readFakeInbox`
  (`packages/server/src/adapters/email.ts` line 188) twice; `readFakeInbox` reads and parses
  **every** file of the shared fake inbox `.tmp/inbox` to find one address. The inbox is pruned
  only of files older than five minutes, at the start of a run (`pruneFakeInbox`,
  `tools/db/global-setup.mjs`), so it grows through a full run (about 160 files after the suite's
  first minute; thousands by its end);
- `seedTemplate` (`tools/seed/templates.mjs` line 72) takes one advisory lock per template key and
  parses the template's config under it, so every file's workspace queues behind the others;
- `seedTenant`: a test tenant, users, an organization, members.

Measure first (time each part under load, count the inbox files; temporary instrumentation), then repair.

**How.**

- **`main` first (read only):** `git fetch origin main`; `git log --oneline HEAD..origin/main --`
  the files named here. Build on what `main` changed, say what it did; do not merge `main`.
- **The proof tool** (`tfx2-proof.mjs` lines 1 to 45): under `--load`, runs until N passed **and**
  the background suite finished a whole round, every run passing (one over 300 s fails). One
  `--load` command at a time, in the background; stop yours before you report. Exploratory runs
  use names other than the gate's (`search`, `f14`, `support-audit`): a failed name is marked for its tree.
- **Reproduce on the old code, under load**, each key:
  `node autobuild/steps/tfx2-proof.mjs proof search-old --runs 100 --load -- pnpm test packages/server/test/search/search.test.ts`
  (`f14-old`, `support-audit-old` for the others). Also try an aid that only strengthens the
  condition the cause depends on (for the inbox: a few thousand fresh messages of other addresses
  in `.tmp/inbox`, in the format `sendEmail` writes; for the lock: other processes holding the seed
  lock in turn); say whether it needs a second vitest run starting beside it (the global setup's
  pruning). Remove the aid afterwards. Keep the 5-minute pruning windows unless the cause is there.
- **Not reproduced** (neither 100 runs nor an aid shows it): `Reproduced <key>: no`, the
  `Not reproduced <key>:` line, and that test file left as it is.
- **Repair the cause**, where it is: a reader that does not grow with other files' mail, a seed
  that does not hold everyone up when the template is already seeded, a helper that does less
  per workspace. `signInAs` keeps signing in through `authRouter()` with the emailed code (only
  how the code is found may stop depending on other files' mail); `crmWorkspace` keeps the same
  members and roles; each file keeps tenants of its own (never share a workspace between files).
  **The fake inbox files, their folder and their format stay as they are**: `e2e/helpers.ts`,
  `e2e/ui.ts`, `tools/dev/stack.mjs` and `tools/rehearse/*.mjs` read them (the check
  `pnpm test:e2e e2e/support.spec.ts e2e/members.spec.ts` proves the browser side still signs in).
- **Not allowed** (`loosen` and `kept` refuse most): a longer limit (a `timeout` option, a limit
  argument of 1000 or more, a vitest setting), `setTimeout` or a sleep, `retry`, `skip`, `todo`, a
  removed case, title or `expect`, an added weak matcher in these files; moving a workspace from a
  case body (5 s) into a hook (10 s) to gain time; splitting a case into more cases (`it.each`) to
  multiply its time; running `signInAs` or `crmWorkspace` calls with `Promise.all` to hide their
  time; in `src` and `tools`, a sleep, a delay, a retry, a statement or lock timeout. Traps:
  `loosen` reads code without strings and comments and allows `.retry(` property calls, but an
  object key `retry:` in a test still counts as a retry option.
- **A product bug** is repaired with a test and named in the report. A change to a `SENSITIVE`
  path of `tfx2-proof.mjs` (here: `packages/server/src/` `auth`, `middleware`, `context.ts`,
  `staff-access.ts`, `provision.ts`, `app.ts`, `procedures/**`, `routes/handoff.ts`, `routes/files.ts`,
  `adapters/email.ts`, `adapters/email-provider.ts`; `packages/db/src`, `permissions/src`,
  `records/src`) is named in the report: its review is the independent review of section 12.
- **Waiting in vitest:** await the event's promise, or `vi.waitFor(fn)` / `expect.poll(fn)` with defaults only.
- Rule 14 of `autobuild/RULES.md` (existing code first): no generic code expected; no dependency; say so.

## Read

- The three test files (the named cases and hooks); `packages/server/test/procedures/support.ts` lines 85 to 135
- `packages/server/src/testing.ts` lines 125 to 190; `packages/server/src/adapters/email.ts` lines 80 to 90 and 180 to 215
- `tools/seed/templates.mjs` lines 60 to 120; `tools/db/global-setup.mjs` lines 1 to 45
- `autobuild/steps/tfx2-proof.mjs` lines 1 to 45 (the proofs and guards)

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
  migrations; `e2e/**`; `packages/server-admin/**`, `packages/db/test/queue-tables.test.ts`,
  `packages/formula/**`; the shared documents; no new screen (rule 16).

## Interfaces

- Consumes and keeps: `crmWorkspace(plan?)`, `signInAs(email, host)`, `seedTenant(input)`,
  `readFakeInbox(to)`, `seedTemplate(conn, actor, folder)`; signatures and results stay.
- Provides: for TFX2S05, in your report, one sentence per key on the cause and the repair, and
  the other test files that build two or more CRM workspaces in one hook (they share the cause).

## Done when

- `pnpm verify` exits 0.
- Each key: the failure shown on the old code, or not reproduced (100 runs, an aid) and unchanged.
- A `forced` key: the same aid, set up again on the repaired code, gives a passing run.
- `… proof search --load -- pnpm test packages/server/test/search/search.test.ts`,
  `… proof f14 --load -- pnpm test packages/server/test/security/F-14-logo-only.test.ts` and
  `… proof support-audit --load -- pnpm test packages/server/test/support/support-signin.test.ts`
  each print `20 runs in a row passed under load`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S02 && … loosen TFX2S02 && … kept TFX2S02 && … report TFX2S02` exits 0.
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm test:e2e e2e/support.spec.ts e2e/members.spec.ts` exit 0.
- `autobuild/reports/TFX2S02.md` has, per key, lines that start (a `- ` bullet allowed)
  `Reproduced <key>: natural|forced|no`, `Cause <key>:` (reproduced), `Product bug <key>: yes, <what>|no`,
  `Proof <key>: <summary line>`, `Not reproduced <key>: <--runs 100 --load command>, <result>` (no),
  `Aid <key>: <set-up, removal, failing run>` and `Aid on repaired <key>: <command> passed` (forced);
  plus `Generalises: yes|no`, the timings, whether a second vitest run was needed, what `main`
  did, and whether a `SENSITIVE` path of `tfx2-proof.mjs` changed.

## For the reviewer

You did not see this work. List the step's files with `git diff --name-status <base> HEAD` (the
base is the parent of the commit `TFX2S02: …`); put each modified file's old version back
(`git show <base>:<file> > <file>`) and move each added file out; run the reproduction the report
gives (for `forced`, with its aid) and confirm it fails as reported; restore everything; for a
`forced` key run the aid on the repaired code; run one proof above once more. Judge each change:
does it remove the cause, or only buy time? If `node autobuild/steps/tfx2-proof.mjs sensitive`
lists this step (or the diff touches its `SENSITIVE` paths), this is the independent review of
`docs/REQUIREMENTS.md` section 12: review sign-in, permissions and isolation as such, and say so.

## Out of scope

- The tests of TFX2S01 and TFX2S03; any other flaky test (name it for the chain session).
