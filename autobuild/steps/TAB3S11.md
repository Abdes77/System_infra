# TAB3S11 · KTB 7: the eight rules, with the database and killed processes

## Outcome

`node tools/kpi/experiments.mjs --only KTB7 --gate` plays 1,000 random histories of tests on the real code and database, with two ticks at once and processes killed in the middle, and judges after each step whether one of the eight rules of design 5.7 is broken. Twelve planted faults prove that it would notice.

## Read

- autobuild/steps/TAB3-common.md ("What always holds")
- tools/kpi/experiments.mjs, tools/kpi/experiments-child.ts and tools/kpi/test/experiments.test.ts (TAB1S10 and S12: the table `KPIS` with `target`, `parts`, `measure`, `run`, `step`; the KPIs of one `run` share the database `erp_experiments_kpi` and a deadline of `DEADLINES_S`; children kept alive that answer the calls of `OPS`, kills, seed, `saveReading`); tools/kpi/feed-hooks.mjs and feed-loader.mjs (a module loader hook)
- tools/kpi/experiment-rules/{histories,judge,faults,random}.mjs (made by TAB7: the pure histories; reuse the generator's parts and the judge's rules where they fit)
- the exports of packages/server/src/experiments/index.ts and packages/server-admin/src/experiments/index.ts; packages/server-admin/test/experiments/apply-kinds.ts

## Owns

- repairs in the product files of this track, see "A broken rule"
- the first thing: run KTB 1 and KTB 2 once. Since the merges their children pass the real gates with the stand-in kinds (`versionsFor` names `a` as the kinds have it in use), and S08a to S10b changed the stores since; where a child does not start a test, repair the harness's kinds or drafts, never the gate
- tools/kpi/experiments.mjs: the entry `KTB7` with a `run` and a deadline of its own, and in `parseArgs` the new options (`--fault` takes today only the two of KTB 2, `--history`, `--close-found`, `--figures`); KTB 1 to 4 measure what they measured; tools/kpi/experiments/{guard-histories,guard-judge,guard-faults}.mjs and tools/kpi/experiments-guard-child.ts (new); tools/kpi/test/experiments-guard.test.ts (new); docs/KPI_LOG.md, autobuild/kpi.json by the command

## Do not change

- The stories, contract tests, applied migrations, `packages/experiment-rules` (a wrong rule there is `STATUS: BLOCKED`), files of other tracks beyond the lines this track wrote in them (`packages/experiments/src/page.ts` is this track's)

## Interfaces

- **A history** is one test of either home, 2 to 4 versions, 30 to 60 steps drawn from: ask for a version (known and new units, with and without `fresh`, acts that pass, that break a `never` or a `most` limit, facts missing), draft replaced, start, start with confirmation, new shares, a list saved, emptied and given a currency, a mode changed for kind and family, switched off and on, a verdict handed over, a tick (two processes at once), a tick that does not come for hours, staff's decide, stop and undo (also of an older apply), staff changing what is in use (also between draft and start), an apply without a test, a kind that tries to apply by itself, the tenant losing the feature. Shares, stops, applies and declines are sent with the newest `rev`, with an old one and without. Verdicts are computed by `verdictOf` from totals the history makes and handed over through the seam of TAB3S08a in the children. When the figures of TAB2 are in the tree, `--figures stored` takes them from there; the default is `given`, and the reading says which.
- **The judge** sees only what a stranger can see: the answers the callers got, the kind's own table of what is in use, and the rows. It holds the eight rules, each with its number; it calls no product function to decide and never corrects anything. **No broken rule**: a visitor and the person he becomes, noted by two processes at the very same moment, may have two versions and both count (TAB3S06a); each of the two units still keeps its one version. For every answer it works out from the acknowledged steps which versions were allowed at that moment; a step in flight at a kill may or may not have happened, both are allowed, half of it is not.
- **Kills**: in at least 300 histories one process is killed with SIGKILL inside a call (at least 200 of them landed, else the run is broken, not passed). Time moves by the clock argument, never by waiting.
- **Speed**: about a minute, at most three, on 4 processors. Four histories at a time, children kept alive over many, and a pool of warm spare children so that a kill does not wait for a start of one to four seconds. A child is one process with a pool of 4 platform connections: ask for more at once in it too (TAB3-common.md, "Connections"): a hang is a finding like any other, told by a time limit per call. If fewer histories or kills were needed to be faster, be slower instead: the numbers are the target. Its own deadline is 600 s: it stops its children, drops the database and records `null`.
- **A broken rule** is a fault of the product until shown otherwise. Find the shortest history, repair the cause in the files of TAB3S02c to S09b (SQL: a new migration from 4325 on), add a case to the test file of that step that fails without the repair, and write it under `Repaired:` (rule, seed, history, cause, files, case). TAB3S14 and the required review read every repair. Never measure around it, never loosen the judge for it.
- **A found history is never lost.** A broken run writes seed, history, kill points, rule and a fingerprint of the product files (a hash over both `experiments` folders of the server packages, `packages/experiment-rules/src` and migrations 43xx) into `.tmp/experiments-found/<id>.json` (`{ id, step, kpi, seed, history, kills, rule, code, closed: null | { at, why } }`; the gate reads `step` and `closed`). While that fingerprint is unchanged every later run exits 1 at once and names it, so that the gate's second try cannot turn it green. On other code the run plays the history 20 times first; only when all pass is the file marked as closed. A finding that was the harness's own mistake is closed by hand with `--close-found <id> "<why>"`. Every one, closed or not, is named in the report line `Found:`, and the reviewers judge the reasons.
- **Twelve faults**, `--fault <name>` and `--fault all`: each is a small change of the source, made by a loader hook in the children only (`{ file, find, replace }`; it fails when `find` is not there exactly once) or a function replaced in the measurement's database: 1 the start ignores the rev, so a draft replaced after the amounts were shown starts; 2 a kind applies in *staff first*; 3 a stage past the share limit passes; 4 a mode changed while a winner waits applies it; 5 a touch is counted and drops nothing; 6 the new revision is written before the versions were checked; 7 the watch is confirmed although a return failed; 8 the apply is recorded in a second transaction; 9 an undo overwrites a later change of staff; 10 units are drawn and noted while the test is paused; 11 a list older than 10 seconds is used; 12 a tenant that loses the feature keeps the version.
  Faults run four at a time; each stops at the first broken history and prints rule, seed and history number. A fault that no history finds within 1,000 is exit 1. A run with a fault records no reading and no finding. Each fault gets histories in which its situation occurs (the generator takes a wish list), and `--fault all` has a deadline of 800 s of its own, at which it cleans up and names the faults not found.

- **From TAB3S07 and S09b**: the event "start with confirmation" sends the `amounts` of the refusal. A list that stops the old version while the allowed winner is watched: after the recheck nobody may get nothing (the winner stands in, counted where the unit was drawn), and the judge calls anything else rule 7; from the save to the recheck a tenant gives nothing, which is no broken rule but a figure of its own in the reading, as is the time after a return to an old version the list stops. The generator makes this list often enough in both homes that each of the three occurs.

## Done when

- `needs TAB3S11` passes; `KTB_STEP=TAB3S11 node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate` exits 0, now through the real gate; `node tools/kpi/experiments.mjs --only KTB7 --gate` exits 0: 0 broken in 1,000; `… --only KTB7 --fault all` exits 0: 12 of 12 found
- `KTB_SEED` repeats a run; the shortest failing history of a fault is replayed by `--history <n>`; a planted broken history stays red on a second run and is played first after a change of code; `erp_experiments_kpi` is gone after a normal run, after Ctrl-C and after a failure
- `pnpm test tools/kpi/test/experiments-guard.test.ts` passes: the judge on hand-written histories, one that breaks each rule and one that nearly does; too few kills; the deadline; a fault whose text is not found
- `node tools/checks/kpi-log.mjs KTB7` exits 0; the three phases and one full `pnpm verify` exit 0
- when product code was repaired: all stories of both homes and `pnpm test packages/db packages/server/test/experiments packages/server-admin/test/experiments` pass (the gate runs them in any case)
- the report has `Verify: exit 0 in <n> s`, `Repaired:` (or "none"), `Found:` (or "none"), `KTB1:`, `KTB2:`, `KTB7:` (broken, histories, kills landed, seconds, figures given or stored), `Faults:` (each with the rule that saw it and the history number), `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Times (TAB3S12); new behaviour; the acceptance list (it has no room, like KTB 1 to 4). No review of its own: TAB3S14's builder and the required reviewer both read this harness.
