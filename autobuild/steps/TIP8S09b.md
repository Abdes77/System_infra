# TIP8S09b: The job that finishes an install, and the staff door

## Outcome

What a crash left of an install is ended by the job `industry.finish`, in every stage of an account, without giving anybody what the acting person may no longer give. Staff install through one file, with overrides and a reason.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## What is there already

The first builder built all of it; its work is in the working tree, its report is `.tmp/tip8s09b-report-1.md` and its lines stand in `docs/DECISIONS.md`. All its own checks passed. Its one whole verify had one red file, `packages/server-admin/test/lifecycle/archive.test.ts`, whose cause is the clock: it fails between 23:00 and 24:00 UTC on the last day of a month, and passed unchanged at 00:00 on 1 January 2027. That is a finding for the keeper (TIP8-F09b-1); the file is not touched. **Read every hunk of `git diff` and the new files against this brief as your own work, correct what is wrong, run the step's checks, then the whole verify, and write the report anew**, with what is still true of the former one. The whole verify counts as the second of three.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.807
- the reports of TIP8S09 and TIP8S09c; `packages/server/src/industry/{install,roles,changes}.ts`
- `docs/design/part-48.md` lines 67 to 78 (D5, D6), 395 to 431 (4.5, 5)
- `packages/jobs/src/account.ts`, `run.ts` 335 to 420 (what the runner does with an account that is not open, and with a closed one), `enqueue.ts` (`jobEvent`, `runAt`); `packages/server/src/jobs/{accounts,index,totals-plan}.ts`; `packages/server/test/jobs/accounts.test.ts`
- `packages/server/test/isolation-jobs/README.md` and one file there; `docs/HOWTO.md`, job
- `packages/server-admin/src/procedures/overrides.ts` 45 to 330; `docs/RUNBOOK.md` 405 to 432 (`pnpm jobs:rebuild`)

## Owns

New `packages/server/src/industry/finish.ts` and the job's line in `jobs/index.ts`, its start in `install.ts` and the word `export` before what the job goes on with there (`carryOn`, TIP8-F09-4); new `packages/server-admin/src/config/layers.ts` with its line; tests `packages/server/test/industry/finish.test.ts`, `packages/server-admin/test/layers/install.test.ts`; the job's isolation input.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `industry.finish`: started by the change itself with a delay of 60 s, looks for rows `planned` or `written` older than that, runs the steps again as the same command, gives up on a refusal with the row `undone` and the reason; no hourly job per company. After a crash between version and roles the admins have their roles within five minutes.
- **Rows of kind `repair` in state `planned` it leaves alone, in every stage and at any age**: `industry.look` (TIP8S11) is their own retry, and an `undone` written here would only be noise. A `written` one it ends like any other. All it needs stands in the row (`asked`, `answer`, `reason`).
- **Never through the door of `installLayers` for a `written` row**: when the acting person lost `customize` or the membership after the crash, that door refuses and the row would stay `written` for good (TIP8-F09-4). The job goes on with `carryOn` of `install.ts` and asks what follows itself. A case of `kill:` holds it: the acting person lost the membership between version and roles; the admins have their roles and the row is `done`.
- **Before it goes on** it asks what TIP8S09 asks when a command is taken up again: are the layers still pinned (else `undone`), is the acting person still a member with `customize`, and with roles to give also `manageMembers` (else no role in their name; the admins' roles are the system's and are given all the same, and the row ends `done` with the refusals).
- **The account.** `defineJob` gets `account: 'records'` and the feature `core`: an event that waits keeps its day's part of the outbox open for every tenant, which is why only two jobs may be `waits` (`packages/server/src/jobs/accounts.ts`, pinned by `accounts.test.ts`), and `records` is the kind of a job whose handler asks the stage itself. So the handler asks `accountOpen`: a row `written` is ended in every stage, since the version is live and only its roles are missing; a row `planned` of an account that is not open (but a repair) becomes `undone` with `account_not_open`, never an install weeks later. The job names its account at `defineJob`; the list in `accounts.ts` is for jobs older than that member and gets no line.
- **A closed workspace**: the runner passes the job by and leaves the event undone. After a reopening the pointer is written again by `pnpm jobs:rebuild --tenant <id>` (`docs/RUNBOOK.md`); then the rules above hold, a `planned` row is `undone` because it is older than an hour. A row `planned` older than one hour is never carried out here, in any stage. Hand the line for the runbook to TIP8S19.
- Staff file: `staffInstallLayers(ctx, { …, overrides: { feature, reason }[] })` calls `installLayers` and then the existing override procedure's function, once per command; it refuses a key beginning with `market.` and a module of `MODULES_BY_CONSENT` (`by_consent`); `installLayers` refuses that module too, for every `by`.
- **Hard rule (design D5)**: as in TIP8S09; staff give through `installLayers`, never beside it.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `kill:` 9 (the process stops after each step, and in the middle of the members, then the job: the same state as without a stop; rolled back meanwhile: `undone`, no role; the acting person lost `manageMembers`: only the admins' roles)
- `account:` 7 (a `planned` row of a repair, restricted and two hours old: left as it is; a `written` one: ended; restricted between version and roles: ended; restricted with a `planned` row: `undone`; closed: passed by, the event open; reopened and rebuilt: ended; a `planned` row of two hours: `undone`)
- `staff:` 3 (without `tenants.write`; without `config.edit`; both: installed)
- `override:` 3 (given once; `market.x` refused; refused after the version: the answer says so)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S09b').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s09b-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S09b verify exit $?"' > .tmp/tip8s09b-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s09b-verify.log | grep -q "^TIP8S09b verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s09b-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S09b.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F09b-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S09b:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- the tests pass with the counts above; `packages/server/test/jobs/accounts.test.ts` passes with no line changed
- the job has its isolation input and `pnpm kpi:k1 --gate` passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The later look (TIP8S11); people who become admins later (TIP8S10); a page to install (TIP4).
