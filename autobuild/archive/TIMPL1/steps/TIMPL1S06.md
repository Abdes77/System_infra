# TIMPL1S06: Harden, the independent review

## Outcome

Somebody who did not see the work has tried to get one workspace's data to another through the shelf, repaired what they found, each with a test, and the isolation and permission measurements pass whole.

Track TIMPL1 builds the shelf of learned import profiles: a workspace offers how the columns of a file
map to fields, staff publish it as a profile that names no workspace, and any workspace may then read
it. The platform tables are shared between workspaces, so **nothing of one workspace's data may reach
another through them**. Nothing calls the functions until a later track (TIMPL). `docs/design/part-40-changes.md`
is "the design"; decisions L3 to L9 are its section 6.

You did not write any of this. This is the tenant-isolation and permissions review of `docs/REQUIREMENTS.md` section 12; the track does not merge without it. Read the code, not the reports of the steps: open those only after your own findings are written down.

## Read

- `docs/REQUIREMENTS.md` section 12; the design L3 to L9, section 7, and the TIMPL1 points and cases 18, 20, 22, 24, 25, 26, 37, 38 of section 9.
- `git diff 305157db -- . ':!autobuild' ':!docs'`: the whole track.
- `docs/HOWTO.md`: "How to add a definer function".
- Never read these whole; search the anchor, read around it: the design (`^\*\*L`, `^## 7`, `^18\.`, `TIMPL1:`); `docs/REQUIREMENTS.md` (`^## 12`); `docs/THREAT_MODEL.md` (`TIMPL1`); `packages/server/test/isolation/world.ts` (`intakeOfferId`).

## Examine, and write one line for each in the report

1. `Examined: functions`. Each of the four and the lock helper: `search_path` with `pg_temp` last, every type and function qualified, no dynamic SQL, grants by name only, owner. What does an answer, an error's message, detail or hint, or an error's **difference** tell about
   another workspace (an id that exists elsewhere, the 50 limit, a wait on a lock, a state that changes by itself)? A broken table check would print the row: can any call reach one? The remembered withdrawals and other rows a workspace can pile up. Extreme inputs: null for each argument, empty and very long arrays, nested arrays, `body` as text, number or null, a NUL escape.
2. `Examined: way in`. The offer function is the only way from a workspace into either table; `erp_client` holds no privilege on them; the K1 inputs swap every id; the search for a planted text covers every platform table.
3. `Examined: publishing`. Only behind `intake.profiles`: a staff role made with another set of permissions, a disabled staff user, a support session in a workspace. Can a profile hold text that nobody confirmed: with `replace`, with `profileId` and no `replace`, with an offer changed between
   `offer` and `publish`, with a list in another spelling, a doubled header, or one that only looks the same? The name of a profile. An unknown member of an input. Is the body that is stored the parsed one? Is a key checked against a draft anywhere?
4. `Examined: what staff see`. No answer, cursor, audit row, log line or error report names the workspace or the person. Decode a cursor. Is a refused publish logged with its input? Does `summarizeInput` keep a member the contract does not know?
5. `Examined: the format`. Try to carry a customer's name, a number of ten digits, an address or a sentence through `readLearnedBody`: keys (40 characters each, up to 200), `typeKey`, `columnCount`, the order of tables, signatures. What passes the format must be stopped by the template check or
   by confirming; say what remains, honestly. Digits of other scripts, joined emoji, combining marks, `__proto__`.
6. `Examined: leaving`. Withdraw and publish, replace, retire, reject and delete, two at a time, in both orders and across two offers; a retired profile; an offer behind a profile that was replaced; a workspace deleted while it offers. After each: no published profile without a standing
   offer (but for a deleted workspace), and no text that should be gone, dead rows of the queue and the audit included.
7. Reuse: nothing here repeats what `@erp/intake` or `@erp/server` already has.

Left open by the review of S03 (`autobuild/reports/TIMPL1S03.review.md`, "Known, low"); decide each here, at the scale of thousands of tenants: offers made and withdrawn again are not limited in number, so one tenant can add small rows without text for ever; `intake_profile_offers.profile_id` has no index, so a withdrawal reads the whole table while it holds the shelf's lock (and so does a deletion of a workspace). Repair with a test, in migration `4031`, or write in the report why it may stay.

Seen once in S04 (one full verify of three; the file alone and the next full runs passed): `packages/server/test/isolation/cross-cutting.test.ts:122`, the control part of the preview-parameter case, got B's branding with `logoUrl: null` and a moment later with B's logo. It showed B's own data, nothing of another workspace, and that code is not this track's. Spend at most a short look on the cause; if this track did not bring it, change nothing there and write what you found in the report under `Verify notes:`.

## Build

- Every finding: a test that fails first, then the repair. A repair of the database is a new migration `packages/db/migrations/platform/4031_intake_profiles_fix.sql`; 4030 is not edited. `Findings:` lists each with its weight, the test and the file, or `none`.
- What cannot be repaired here goes under `Findings:` as open, in plain words, and into `docs/THREAT_MODEL.md` (one added line at the track's row).
- One line at the end of `autobuild/FABLE_OWED.md` (the brief allows this file): `` | TIMPL1 | TIMPL1S06 | independent review of tenant isolation and permissions of the shelf of learned profiles: definer functions, publishing, what staff see (done on Opus at high) | `git log --oneline --grep '^TIMPL1S06'` | ``, under a
  heading `## Track TIMPL1` with the table's head as the sections above have it.
- `Attack cases changed:` with the reason, or `none`. Cases may be added.
- After the full run: `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`, one after the other, not beside another test run.

## Do not change

- `packages/intake` (another track's unmerged work): no change and no stand-in of it. If something is
  missing or wrong there, report `STATUS: BLOCKED` with the exact name.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`). No frozen clause changes in
  this track; if one seems needed, stop and report `STATUS: BLOCKED`.
- The plan, the briefs, `autobuild/steps/` and every build tool.
- No new feature, no clean-up for taste. `pnpm kpi:k1` and `pnpm kpi:k2` write `autobuild/kpi.json` and `docs/KPI_LOG.md`: keep that.

## Decisions to write

- One line for each finding whose repair chose between two ways, and one that says who reviewed (Opus at high, not Fable) and that the chain's rule asks for it.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat).
- An edited migration is refused where it ran before ("its file has changed since"). Only for **this container's own local** databases `erp_dev` and `erp_test` (test
  rows alone; never another server), builder and reviewer rebuild them with
  `node --input-type=module -e "import { psql } from './tools/db/lib.mjs'; for (const d of ['erp_dev', 'erp_test']) psql('drop database if exists ' + d + ' with (force)')"`
  `&& pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test`.
- Your gate, printed: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPL1S06').checks)console.log(c.cmd||c)"`.
  First run `node autobuild/steps/timpl1-checks.mjs static` (typecheck, lint and check side by side) and your own test files. Never two test runs at once: they share one database.
- Then the full run, once, in the background (17 to 30 minutes):
  `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpl1/TIMPL1S06.log 2>&1 &`, and wait with
  `timeout 240 sh -c 'until tail -n 1 .tmp/timpl1/TIMPL1S06.log | grep -q "^exit "; do sleep 5; done'`, repeated. Right after it ends, before any other verify command (it empties
  the folder): `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S06-verify.json`. The gate reads that copy **and** the log. Report line: `Verify: exit 0`, alone on its line; also `Verify time: <s> s`.
  **Any change of code after the run began needs a new full run**, a comment or a format too: the gate compares the files' times with it. The report and `docs/` may still change.
- A failing test outside your work: run its file alone. If it passes, run the full verify again and note it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never skip, retry, loosen or raise a limit.
- A report line this brief names is **one line that starts at column 0** with the given words and goes on after the colon: no list sign, no bold, no line break; for example `Attack cases changed: none`.
- Decisions: lines at the end of `docs/DECISIONS.md` under `## Final build, track TIMPL1` (make the heading if it is not there), each `- TIMPL1S06: ...`. Change no line of another track.
- No commit, no push. Under `autobuild/` write only your report and the file this brief names.

## For the reviewer

- You changed no code: do **not** run the full verify; the builder's run stands. Run the step's own checks (the gate, printed as above) and say so.
- You changed code, or a test: run the full verify as above when you are done, keep its log and JSON under the same names (they replace the builder's), and write `Verify after the review: <result>, <s> s` in your report. The gate fails without it.
- Confirm that `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. List changed frozen files (none expected).
- This step's reviewer: S07 may not touch code, so what you change here is verified by you or by no one.

## Done when

- The six `Examined:` lines, `Findings:` and `Attack cases changed:` stand in the report, each saying something that was tried.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- Every finding is repaired with a test, or named as open.
- The line in `autobuild/FABLE_OWED.md` is there; typecheck, lint, check pass; `Verify: exit 0`.
