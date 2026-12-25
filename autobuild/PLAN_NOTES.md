# Plan notes, track TADI

Written by the planning agent on 22 December 2026 on `claude/final-build-tadi` at `c59891fb`, corrected after
three critics (`autobuild/PLAN_REVIEW.md`). 40 steps: 12 free, 28 after a missing track. Nothing is built yet.

## Orders to the track session (they win over ORCHESTRATOR.md)

**1. Models.** The plan's `models` has no `fable`, so the script never starts a Fable builder. Attempt 2 and later
of a Sonnet step, and every rewriting of briefs in a rescue, run on `opus`, effort `high`, whatever is printed.

**2. The Fable list.** The review of exactly these steps is started with model `fable`, effort `high`, and otherwise
as the script prints it, also at a second or third try of that review:

| Step | The question |
| --- | --- |
| TADIS21 | what crosses tenants through the lock per Page, and can a write happen without it |
| TADIS08 | can another kind of change be sent twice, skipped, or without its check (code that moves money); only the diff in TADS's files and the form's own files |
| TADIS10c | which tenant, by what proof |
| TADIS12b | written as which role, into which record; and the six tables |
| TADIS13a | the open route |
| TADIS15b | who may read or change what |
| TADIS10d | by what proof, TADM's side (only when it is built) |

- Read the account's Fable usage of the week before each. Below 70 %: Fable. At 70 % or more, or when Fable is refused:
  `opus` at `high`, and the reviewer adds the step's line to `autobuild/FABLE_OWED.md` (step, what, commits, files).
- The gate checks it (`tadi-checks.mjs fable <step>`): the review report says `Reviewed on: fable` or `opus`, and with
  `opus` the owed line is there. When the weekly usage has reset before the track closes, repeat the owed ones.

**3. Before "ready".** `node autobuild/steps/tadi-checks.mjs since-review` compares the files of each Fable review with
the state that review saw (TADIS13b, 14a, 16, 17a, 17b and 18 may mend them later). Anything changed: **one** Fable
review reads only that later diff, all steps together, by the rule of order 2. Nothing changed: say so. Run it before
the run is moved to the archive. TADIS19's report has the output as it was then.

**4. Steps side by side.** The steps of one batch (below) do not depend on each other. They are built at the same time:

1. The last gate has passed and the main checkout is clean. `next` has printed the build of the batch's first step:
   start no agent for it there.
2. Per step: `git worktree add --detach /home/user/wt/<step id> HEAD`, then `pnpm install --frozen-lockfile` in it.
3. Per step one builder with the model and effort of the plan and the prompt the script prints, with the worktree as
   the root of the repository and the step's id and title. It owns only its files, runs its own tests and typecheck,
   lint and check, not `pnpm verify`, and leaves its work uncommitted. The test database is shared: its tests use
   tenants of their own or a scratch database.
4. All have reported `STATUS: DONE`: one more worktree `/home/user/wt/joined`. Take each step's changes with
   `git add -A` and `git diff --cached --binary HEAD` in its worktree and `git apply --3way` here, `autobuild/` left
   out. Two steps that added lines to the same shared list are joined by hand, both sides kept.
5. One full `pnpm verify` there, in the background, **with nothing beside it**: no builder, no second test run. A red
   test of the batch goes back to that step's builder (a new agent) in its worktree; then join and run again.
6. Exit 0: put `Verify: exit 0 (joined run of 05a, 06a, 07a, 10a)`, with the ids of the batch, into every report of
   the batch in place of `Verify: joined run follows`.
7. One step after the other, in the order of the plan, in the main checkout: when the script has printed the step's
   build (it deletes an old report first), apply that step's changes **with its report**, run `gate`, let the printed
   review run, run `gate` again. A gate that fails goes on there in the usual way, and the step then makes its own
   full run.
8. `git worktree remove --force /home/user/wt/<step id>` for the worktrees of the batch, when all are done.

A review changes code after the joined run; the full run of the next batch covers it.

**5. Waiting for TADS.** After TADIS00 `pause`. When pull requests 117 (TADT) and 124 (TADG) are both in `main`:
merge `main`, move TADIS06b directly before TADIS01 in `plan.steps`, `replan`, build it, pause again. Without the move
the script would take TADIS01 first. When TADK, TADH and TADS are in `main`: merge it, `resume`.

**6. TADIS01 corrects the briefs.** It is of kind `integrate`, so the script stops after it: put the sentences of its
`Plan changes needed:` into the briefs, `replan`. The same after TADIS00 and TADIS13b.

**7. Left out at closing.** TADM or TADV not in `main` when TADIS18 is done: `block` TADIS10d or TADIS14b, nothing
depends on them, and tell the chain session.

## Batches

The free half, in the order of the plan:

| Batch | Steps | Full verify | Shared lists |
| --- | --- | --- | --- |
| 1 | TADIS02a, TADIS02b | none of their own; TADIS03's covers them | `docs/DECISIONS.md` |
| 2 | **TADIS03 alone** (the only migrations of the free half) | its own | – |
| 3 | TADIS05a, TADIS06a, TADIS07a, TADIS10a | joined | `docs/DECISIONS.md` |
| 4 | TADIS05b, TADIS10b, TADIS11a | joined | `docs/DECISIONS.md` |
| 5 | TADIS12a alone | its own | – |
| 6 | **TADIS00 alone** | its own | – |

After TADS (TADIS01 may correct this table):

| Batch | Steps | Shared lists |
| --- | --- | --- |
| 7 | TADIS01 alone | – |
| 8 | TADIS04a alone (migrations) | – |
| 9 | TADIS02c, TADIS04b, TADIS05c, TADIS07b (and TADIS06b, if not built yet) | `docs/DECISIONS.md` |
| 10 | TADIS08, TADIS09a | `docs/DECISIONS.md` |
| 11 | TADIS09b alone | – |
| 12 | TADIS09c, TADIS15a | `docs/DECISIONS.md` |
| 13 to 15 | TADIS10c, TADIS11b, TADIS11c, each alone | – |
| 16 | TADIS12b, TADIS13a | `docs/DECISIONS.md` |
| then | one after the other: 13b, 14a, 15b, 16, 17a, 17b, 18, 10d, 14b, 20, 19 | – |

Never TADIS11c beside TADIS12b: both write `advertising/jobs.ts` and `isolation-jobs/advertising-leads.ts`.
TADIS02a, 02b and 20 make no full run of their own; TADIS03 and TADIS19 follow them.

## What is not free, and why

| Step | Needs | Why |
| --- | --- | --- |
| 01 | TADK, TADH, TADS | compares names with the merged code |
| 02c | TADS, TADH | adds operations to TADS's simulated wires, through the real door |
| 04a, 04b | TADS, TADH | alter routes, due list, platforms, alarm codes, settings; `dueLimit` stands beside `due` |
| 05c | TADK, TADS | `parseLanding`, `ClickIdName`; the ad is found in the copy of the platform |
| 06b | TADG, TADT | only the wires of Meta and LinkedIn are in `main` |
| 07b | TADS | stores into `tenant.ads_settings`, raises alarms |
| 08 | TADS, TADK | steps, claim and read-back of a change; the marker |
| 09a, 09b, 09c | TADS | identities, routes, account rows, needs, the due list |
| 10c, 11b, 11c | TADS, TADH | `readWire`, routes, the tenant's own ads, due list, pace |
| 12b | TADS | the stored role, the account's zone, texts, the feature key |
| 13a | TADS, TADH | routes, the wire's `leadHook`, the app's secret of `meta_ads` |
| 13b, 14a, 15a, 15b, 16 to 20 | TADS | stand on the steps above, the report, the module `advertising` |
| 10d; 14b | TADM; TADV | TADM's proof; one entry in TADV's meters |

The later briefs were written from the spec and from TADS's plan (`3c17d133`); TADS had built nothing: every name of
it is a plan, not code.

## Settled by the plan

Each is one DECISIONS line of the step named.

- 03: the sealed boxes may be 1 MiB: 50 fields of Q41.1623 are about 590 KiB sealed, and TADS's 64 KiB would refuse a
  person's lead. Columns the rules need and the spec's tables lack: receipts `attempts`; forms `not_taken`; scopes
  `structure_asked_at`, `alarmed`; reads `narrow`, `hold_since`; origins `counted_day`.
- 05a: `writeOrigin` is the layer below `recordOrigin`: the row is free, reading an address is not. 12a writes the
  platform's ids with ours null, which Q41.1605 allows; 12b changes the call.
- 09a: an answer proves a connected Page for the instant its request was **sent**, as TADM dates its lists.
- 04a: `updated_by` of the settings table has a file of its own, tenant `4152` (once `4153`). `ads_due_tenants` goes up to 1,000: with TADS's
  200, `dueLimit` 600 has no effect.
- 04b: the feature key comes here, not in TADIS14, because 08 and 11c name it; the switch has the form of TADS's
  tool (commands `leads-off`, `leads-on`).
- 11: the spec's TADIS11 is three steps: rules (11a), one read (11b), the job and the upkeep of Pages and forms (11c).
- 17b: one more planted fault, `one_sign_in_gives_up`.
- TADIS00 has a number the spec does not know. Documents (20) stand before the acceptance (19).

## Holes in the spec, planned the right way

Each has its DECISIONS line in the step; `autobuild/SPEC.md` is not changed.

1. **Q41.1627 step 5 against Q41.1629** (05a): the count is told to the lead job only, but every new origin row with a
   known platform counts, a website lead too, and `recordOrigin`'s answer gives nobody what is needed to count. Line:
   "TADIS05a: the lead count of Q41.1629 is written by `writeOrigin` with the row, for every source; no caller counts."
2. **Q41.1609** (05b, 12a): it closes only a receipt in `writing`; one that was parked after its record was made would
   bring a deleted person back. Line: "TADIS05b: a deleted record ends or resets every receipt that names it and is
   not at its end (`new`, `waiting`, `writing`); the finish of TADIS12a writes only while `record_id` is still its own."
3. **Q41.1628 and Q41.1642** (05b): "waits 60 days" against design section 7, and receipts deleted after 25 months
   against "`left_box` stays as long as its record". Lines: "TADIS05b: a receipt that names a record never expires;
   one that names none expires after 60 days in any open state." and "TADIS05b: a receipt with a `left_box` is not
   deleted by age."
4. **Q41.1611** (08): the row of a form made by hand is never written, so the tenant's own form would not be known as
   its own; and a lead that is faster than the read-back makes a second row for one form. Lines: "TADIS08: the marker
   row is written when the change begins to wait." and "TADIS08: `linkForm` merges a row found by its id into ours."
5. **Q41.1612** (10b, 09b): a form confirmed during a read would lose its earlier leads when that read ends. Line:
   "TADIS10b: `rereadFromHold` ends a running read as stale; every path that makes a form readable calls it."
6. **Q41.1625 against Q41.1615** (11b): reading a refused Page every 6 hours never gives the two rounds of lists 60
   minutes apart. Line: "TADIS11b: `auth` or `permission` at a connected Page starts `lookForPage`, again after 60 minutes."
7. **Q41.1614 against TADS's `tidyRoutes`** (09c): TADS claims a missing route of any open account again; the spec
   forbids it for a managed Page and for `lost_access`. One tidying, with the spec's rule.
8. **The gap in Q41.1615** (10a, 09a) says "the sign-in's Pages"; read as TADM's Q41.1234: every working sign-in gave a
   complete list and none had the Page. For the same instant `after`, TADM asks again and TADI accepts: tested in 10d.

## For the chain session

- The eight points above; 1 to 6 change what the text of the spec says, in the direction of not losing, doubling or
  bringing back a person.
- For TADS, cheap if done from the start: `ads_due_tenants` up to 1,000; the alarm code `scope_lost`; the argument
  `p_lost` of `ads_route_remove`; `tidyRoutes` not claiming a managed account's Page or a route in `lost_access`.
- TADS plans most of Q41.1604 itself in `4119`, with claim ids; platform `4153` (once `4152`) adds only what is missing.
- Up to six Fable reviews, one of them only with TADM, and at most one more over later changes.
- If TADM or TADV is not in `main` at closing, that track connects the proof (its Q41.1234) or adds the meter.

## Where the track is parked (chain C, 23 December 2026)

13 of 40 steps are done and reviewed: the whole free half, TADIS00 and TADIS06b. `main` 7e4746361 and TADG's held head 497b3b327 are
merged here. The later briefs are corrected after TADIS00. The run is paused; the chain session wakes it.

**To go on:** `git fetch origin`; merge what holds TADK, TADH and TADS (`main`, or the head the chain session names); for a held
branch add its head and our merge to `HELD` in `autobuild/steps/tadi-checks.mjs`; `node autobuild/ab.mjs resume`; build TADIS01.
The full verify of TADIS01's successor covers the one test file TADIS06b's review changed (`fixtures/wires.test.ts`).

**What of TADS comes first** (read from the titles in its plan, not from code). Batches 8 and 9 (04a, 02c, 04b, 05c, 07b) stand on TADSS03a, 04, 05a to 05d, 06, 07b, 08a to 08c, 10a,
11a and 19b. TADIS09a adds 11b and 11c; TADIS08 adds 09a, 10c, 15b, 15c, 16 and 17; TADIS11b and 12b add 14, 22b and 25c.

**Told by the chain session (23 December, 18:15 UTC).** (1) Keep the call of `subscribeLeads` in one place: TPO6 (part 58) replaces it,
because one function must write a Page's webhook fields for all its routes (TADIS09b, 11c). (2) The rule against new screens ends
when pull request 159 is in `main`: from then on a step builds its screen with the feature and adds no row to
`autobuild/UI_DEFERRED.md`; the shell, navigation and tokens belong to TUI01. TADI has added no row so far.

## Taken over by chain E (25 December 2026)

The run goes on on `claude/final-build-tadi-e`; `main` f4948a84c is merged (TADG and TADT are in it). From the chain session:

1. **TADIS21, one lock per Page, comes first** and is free. TADIS09b and 11c stand on it. It is **not in `plan.json`**: TADIS01 was
   already issued when the run was parked, and the script takes no new step then but by a rescue, which would use up the one rescue of
   TADIS01, on which every later step stands. So the track session builds it beside the script, the run paused, by the same rules: brief,
   builder, full verify, independent review, reports in `autobuild/reports/`. TADIS09b's "Owns" names its files. At closing compare
   its two files with its review by hand (`git diff <TADIS21: review> HEAD -- <files>`): `since-review` lists only steps of the plan.
2. **Subscribing at Meta** (09b, 11c) goes under that lock and through the binding: read the Page's fields (`readPageFields`), then
   `leads.subscription`, which answers nothing to do, or `subscribeLeads { identityId, seen }` sent within 60 seconds of the read, or
   the need `lead_subscription`. An unclear reading: nothing is sent, the Page is polled every 5 minutes and read again after a day.
   Test: a Page that has `messages` and `feed` keeps both. `leads.subscription` is added by TADS (07b) and filled for Meta by
   TADF2 (TADF2S04h): this part waits until **both** are in `main`. The bare call `subscribeLeads` of the older briefs is never made.
3. Never `URL.canParse`; `new URL` in a `try` (order 679).
4. The repository is public: the attack steps of a fault not yet repaired in `main` go by message to the chain session, never into a
   pushed file (order 685).
5. A job says what it does in an account that does not pay, `defineJob({ account })` (order 684): one that only pauses, pays back,
   deletes or records is `records`; one that opens or spends never runs in a restricted or shut account. Until the form is in
   `main` the wanted value per job stands in the step's report. The two jobs of the origins only delete and count: `records`.
6. Migrations (the block is 4150 to 4159; chain session, 25 December 2026): tenant 4150 and 4151 are used; tenant `4152` is the settings
   writer of 04a (once `4153`), only if TADS did not add `updated_by` (its steps 02b to 02d); the platform migration of 04a is `4153` (once `4152`).
7. No screen: TADU1 to TADU5 build them. TADU3 and TADU5 use the procedures of 15a and 15b (their specs: pull request 224).
8. Models of the reviews and builders: `autobuild/COORDINATION.md`, section 13.
9. The acceptance core is full (order 764): this track adds no suite to the core list of `tools/accept/suites.json`. Its KAD runs stand
   outside with their own command and reading, named in the closing report as "not in the acceptance run yet" (17a, 17b, 18, 19).
10. A feature key stands after `main`'s in `packages/config/src/features.ts` and in the list of `contract.test.ts` (04b).
11. No tenant column named `version` unless it is a save counter: a restore renumbers it (order 810). 4150 and 4151 have none; 04a's 4152 neither.
