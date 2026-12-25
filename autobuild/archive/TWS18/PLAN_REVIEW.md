# Review of the plan of TWS18

Three critics on Opus at high (23 December 2026): architecture (12 findings), step design (13), cost (14). All were checked against the code. `ab.mjs validate` reports no error and no warning. Every mode of `autobuild/steps/tws18-checks.mjs` was tried in a throwaway clone, a passing and a failing case each.

## Procedures for the session that runs the build

**From TWS18S08 on** (replan for order 41) read in procedures 1 and 2: TWS18S14 for TWS18S05, TWS18S14b for TWS18S05b, TWS18S13b for TWS18S04, TWS18S15 for TWS18S06; what is different stands under "Replan for order 41", as do the procedures 0 and 4 to 6 for the new steps.

The gate prints the next action together with its result, so a change of the plan between two steps needs a pause **before** the gate. `gate` works while the run is paused.

**1. Fable or Opus for TWS18S05 and for the review of TWS18S05b.** Fable is the default.

1. While the review of TWS18S04 runs, read the usage: `get_session` without an argument gives this session's id; `list_events` with that `session_id`, `kinds: ["rate_limit_event"]`, `limit: 100`. In the newest event, `rate_limit_info.usageScopes.*.utilization` is Fable's own meter, without it `unifiedWindows.seven_day.utilization` counts.
2. **Under 0.70, or unknown** (no such event; ask the chain session once and do not wait): change nothing. The step starts on Fable.
3. **0.70 or more**: `node autobuild/ab.mjs pause "S05 on Opus"`; when the reviewer of S04 is done, `node autobuild/ab.mjs gate --wait 540`. When it passed: in `autobuild/plan.json` set `model` of TWS18S05 to `opus` and `review.model` of TWS18S05b to `opus`; add the rows below; `node autobuild/ab.mjs replan`; `node autobuild/ab.mjs resume`; `node autobuild/ab.mjs next`. When
   the gate failed: `resume`, `next`, and start again at the pause.
4. **Fable is refused when the agent starts** (its name, or its limit): start the printed prompt on `opus` at `high` instead, the one exception to "do not change the model". When that agent is done and before the gate, add the row.
5. Before TWS18S05b's review starts, read the usage again; at 0.70 or more do as in 4.

Rows at the end of `autobuild/FABLE_OWED.md` (the gate looks for the step's id; a row belongs only to a review that ran on Opus):

```
| TWS18 | TWS18S05 | independent review of the public door (tickets, counters, sum, key), done on Opus at high | commits of TWS18S01, S02, S04 |
| TWS18 | TWS18S05b | review of the repairs to the public door, done on Opus at high | commit of TWS18S05b |
```

**2. No MUST and no SHOULD from TWS18S05: take TWS18S05b out.** While the agent of S05 works: `node autobuild/ab.mjs pause "S05b needed?"`. When it is done: `gate --wait 540`, then `grep -E '^### TWS18-F[0-9]+ (MUST|SHOULD)' autobuild/reports/TWS18S05.md`. Nothing found: delete the step TWS18S05b from `autobuild/plan.json`, set `depends_on` of TWS18S06 to TWS18S03b, TWS18S03c and
TWS18S05, and `node autobuild/ab.mjs replan`. In every case then `resume` and `next`. Forgetting this costs a step, never a repair.

**3. Fable nowhere else.** In a rescue never `node autobuild/ab.mjs retry` (it takes the strongest tier); use `replan` with a corrected step on `opus` at `high`. A third review try printed on `fable` for a step other than TWS18S05b is started on `opus` at `high`.

**4. A red acceptance (TWS18S07 reports BLOCKED).** `replan`: TWS18S07a repairs on `opus` at `high` (review `opus`, for the door `fable` as in procedure 1), TWS18S07b is the acceptance again, its brief and its checks `verified` and `says` with the new id.

**5. The closing message** carries the two lines for TWS1's spec and the hand-over of `ticket.ts` from autobuild/reports/TWS18S07.md. After merging `main`, when packages/site exists, do that hand-over with a builder on `opus` and run what the line names.

## Findings: architecture

| # | | What was done |
| --- | --- | --- |
| 1 | applied | Two lanes, each capped at `perAddress.max` with trusted sendings included; `proofAfter` over `perAddress.max` is a `TypeError`; no address counts under one fixed word; the factor of two is in the decisions, the HOWTO and the tests |
| 2 | applied | `Ticket.digest`, claimed as `site.sending`; other words give `key_reused`, answered by the new `askAgain`; cases in sites-door.test.ts |
| 3 | applied | "512 MB" means added by one picture; absolute peak reported; 1 GB instance in the decisions, HOWTO, ARCHITECTURE and the closing message |
| 4 | applied | 8 s waiting (`waitMs`, up to 60 s for jobs) and 10 s work, so an answer within 20 s; only `picture_busy` is worth another try |
| 5 | applied | Limit admitted in the decisions; KWS9 reports an office behind a robot's address, ungated |
| 6 | applied | On `confirm` the client fetches a new `script` ticket, the `plain` one only when that fails |
| 7 | applied | `proofAfter` 0 to `perAddress.max`; 0 means trust is always lost |
| 8 | applied differently | `autobuild/specs/**` is closed to steps (RULES.md), so the two lines for TWS1 are in the acceptance report and the closing message, and in the head comment TWS1 has to read; BUILD_REPORT keeps Q45.1805 open until TWS1 |
| 9 | applied, the sweep not | A counter over its limit is remembered in the process and not written again, bounded map; many addresses stay an admitted limit. No sweep from the door: it scans the whole table, which does not belong in a public process with a 2 s limit, and the sign-in codes run it. A challenge still costs 1 ms a request |
| 10 | applied | PNG rebuilt from its five needed chunks before the decoder |
| 11 | applied | Transparent pixels must not colour the edges, with a test; the method is a hint |
| 12 | applied | 10 s to read a body |

## Findings: step design

| # | | What was done |
| --- | --- | --- |
| 1, 2 | applied | `verify` writes a committed record with a hash of the content outside autobuild/ and docs/; `verified` is in the gate of every step that changes code, compares the hash and the report's seconds. A record can still be typed by hand; more than that was not built |
| 3 | applied | The helper's SHA-256 is the first check of every step, in both phases, and the file is under `protect` |
| 4 | applied | S05's gate demands a passing case in `review.test.ts`; S05b's gate compares the file with S05's commit in both phases. One file only, as pictures left that review |
| 5 | applied | `docs/HUMAN_TODO.md` allowed |
| 6 | applied | `under-load.mjs` readings in S03 and S03b, `ALONE_FILES` entries allowed and nothing else in vitest.config.ts; shorter test times demanded |
| 7 | applied | Answers and findings must name each other; case does not matter |
| 8 | applied | Mode `probes` compares what S05 changed with the last commit |
| 9 | applied | Cheap checks first |
| 10 | applied | Mode `ticket` in S02 and S05b; the hand-over names importers and commands |
| 11 | applied | TWS18S03c |
| 12 | applied | `ImageData` in the hints of S03 |
| 13 | applied differently | S03b is built on Opus, so what it finds is repaired in the step; BLOCKED would have parked the test and cost a second step |

## Findings: cost

| # | | What was done |
| --- | --- | --- |
| 1, 2 | applied | Procedure 1, markers in the titles, unknown usage means Fable |
| 3 | applied | S05b is reviewed on Fable, door repairs only |
| 4 | applied | S05 covers the door, `ticket.ts` and KWS9; pictures get attack questions for the Opus reviewers of S03 and S03b; SPEC.md corrected, line in docs/DECISIONS.md |
| 5 | applied | `max_attempts` 2. A list `models` without `fable` is not possible: `validate` refuses a step or review on a tier outside it. Two ways to Fable remain in `ab.mjs`, see procedure 3. The conflict with CHAIN.md (4) goes to the chain session |
| 6, 7 | applied | S06 documents, S07 acceptance without a review; e2e, K1, K2 and KWS9 run once, in the gate; red goes to BLOCKED and procedure 4 |
| 8 | applied | "For the reviewer" in TWS18-verify.md: no full verify without a change outside autobuild/ and docs/, else again |
| 9 | applied differently | see step design 13 |
| 10 | applied | Procedure 2 |
| 11 | applied | The wrong run is small and writes nothing; 4 minutes aimed at |
| 12 | applied | `findings` and `repaired` demand the row when the review ran on Opus |
| 13 | applied | `check:licences`, `pins`, `egress-only`, `no-eval` left out: `--only check` runs them |
| 14 | applied in part | Measurements and technique are hints apart from the contract; decision lines keep choices only; the verify text is in one file. TWS18S01 stayed as long as it was: findings 1, 2, 7, 9 and 12 of the first list added to its contract |

## Replan for order 41 (23 December 2026)

The steps up to TWS18S07b followed a spec that the repaired design (second and third review of part 45, order 41) replaced while the track was being built. `autobuild/SPEC.md` is now the text of `autobuild/specs/TWS18/SPEC.md`, byte for byte. What no longer fits is rebuilt in TWS18S08 to S16; what still fits stays with its tests. The done steps and S07b stand in the plan as they were; their checks are never run again (`ab.mjs` runs the
checks of the step in progress only, `cmdGate` and `cmdRunGate`), so the helper could grow and its new SHA-256 stands in the new steps alone.

### What changes and what stays

| | First build | Now | Step |
| --- | --- | --- | --- |
| Counters | `countRequest`, rows in `auth.verification`, cleaned by the sign-in | `countDoor` in `platform.door_marks` (4578), three functions for `erp_client` only, job `door-clean` | S09, S10 |
| A rule's numbers | `proofAfter` for each address, `perSite` as the site's trust | `proofAfter` for the site, `addressTrust` as a tightening a rule may add, `perSite` above which all is `suspect` | S10 |
| Database slow or away | throws when the driver does | throws after 1.5 s, the query cancelled, nothing let through | S10 |
| Ticket | site, place; used by the caller's claim everywhere | also one endpoint and a `command`; used up by the door, last of all, or by the caller of form, booking, order | S11 |
| Second sending | `key_reused`, then `askAgain` | at a `door` endpoint `confirm` with a ticket that carries `command`; at a `caller` endpoint as before | S11 |
| Script | `packages/server/src/sites/door/browser/ticket.ts` | `packages/site/src/client/ticket.ts`, sends a repeat once by itself, asks tickets `for` an endpoint | S11, moved in S13b |
| Pictures | files beside the thread, read in it; a missing file is `picture_broken` | `wasm/<name>.wasm`, read and compiled by `images/wasm.ts` at the first call; `picture_unavailable`; the list is `FUNCTION_FILES` | S12 |
| KWS9 | (a) to (c) | also (d) and (e) | S13 |

Stays untouched: the order of the checks before the counters, the reading of the body, origin, trap, keys, the two lanes, the sum and its proof, `confirm` for a missing or old ticket and the twin of a young one, `suspect`, `doorState`; of the pictures every limit, thread, order and look, and the 500 hostile files.

### The old findings F1 to F9 with the new table

| | Repair of TWS18S05b | Holds? |
| --- | --- | --- |
| F1 | 50 x `perAddress.max` sums for an address, in the memory of the process | Yes, unchanged: it protects the process, not the table |
| F2 | /56 in place of the /64 over all sites, /48 per process | Yes, and better: the /48 goes into the table, which only the frozen case P5 kept out of the sign-in's |
| F3 | body buffer grows from 1 kB | Yes, unchanged |
| F4 | (c) and the solving program are gated | Yes; (d) and (e) come on top |
| F5 | `__proto__` is `bad_request` | Yes, unchanged |
| F6 | `TypeError` for a site without ids | Yes; the same for a rule that is not in `DOOR_RULES` |
| F7 | port and brackets taken off the address | Yes, unchanged |
| F8 | noted: refusals carry no words | Yes, noted for TWS8; `DoorUnavailable` is a 5xx, with which the script keeps the words |
| F9 | without Chromium no pass | Yes; the same for a load under 200 a second |

Which old probes change with the design and why that is no weakening: the tables in the briefs of S10 and S11. The mode `kept` compares every test file of the door and the pictures with the commit of TWS18S06 (no fewer cases, no fewer expectations, every probe of `review.test.ts` under its name); question P9 of TWS18S14 reads the same on Fable.

### Thought through

- **Counters, sum, then the ticket.** `door_use` is the last statement before `ok`. A challenge, `too_many` and a timeout leave the ticket unused; a timeout of `door_use` itself may leave it used with nothing done, which the repeat heals. At a `caller` endpoint the door writes no mark, so the note and the effect are one transaction there.
- **The fresh ticket of a repeat** has its own issue time and 24 hours; that its signed `command` is not its id is what spares it the 2 seconds. Only the door makes such a ticket, for one that has waited. A chain may be long and gains nothing: every link costs a counted sending, and all have one `command`. An expired ticket hands its `command` on too, so a page left open does not note twice.
- **`digest` and `askAgain`** are not in the spec. They stay for form, booking and order, because by `command` alone corrected words would get the answer of the first ones and be lost (finding 2 of the first plan review). The spec's fields come first and suffice.
- **`proofAfter`.** The spec of TWS18 does not say what it counts; TWS8 (Q45.811) does, "30 an hour on the site", with 10 an hour for an address, which the first build refuses as an error. The caller's text was followed. Not solvable here: KWS9 lets at most 1 % of 200 people be suspect within one hour, and with 30 on the site most of the 20 without script are, with robots and without. S13 reads both; the orchestrating session sends the contradiction to the design's
  owner. Until then the gated number holds for the measurement's own rule, and KWS9 says so.
- **`countDoor` in two apps.** The client app has no `SITES_SIGNING_KEY` and shall have none (D20, TWS9 Q45.904), so the counter's hash falls back to the app's `AUTH_SECRET`; with neither it throws.
- **The platform pool** has 4 connections, which the lookup of hosts and the sign-in share: the door takes at most 2.
- **Rights.** `erp_client` only, as the spec says, though section 3 of the contract names `erp_admin` beside it for most functions; the three rows say so.
- **`UNLOGGED`** was looked at and refused: a hosted database that sleeps and wakes would forget the used tickets. Writing without waiting for the disk gives nearly the same relief.
- **The job** runs from the cron of the client app, whose calls have 20 s for all tenants: 10 s at most, once a minute, 10,000 rows a statement.

### Procedures for the new steps

- **0 (the merges, before TWS18S08).** While the checks of TWS18S07b run: `node autobuild/ab.mjs pause "order 41"`, then `gate --wait 540` until S07b is `done`. `git status --short` must be empty (else commit it as "autobuild: paused"). Then, as two real merges, whose parents the helper reads:

```
git merge --no-ff 80a8b29c9
git merge --no-commit --no-ff 7a283f8b6
git checkout HEAD -- autobuild                     # TWS7's run files stay out
git ls-files autobuild | while read -r f; do git cat-file -e "HEAD:$f" 2>/dev/null || git rm -qf --cached -- "$f"; done
git clean -fdq autobuild
git checkout --theirs -- tools/kpi/sites.mjs pnpm-lock.yaml
# docs/DECISIONS.md, docs/HOWTO.md, docs/KPI_LOG.md: keep both sides, take out the marks only
pnpm install                                       # writes our packages into the lockfile again
git add -A && git commit -m "Merge TWS7 up to TWS7S08 (7a283f8b6) without its run files"
```

  Copy SPEC.md, plan.json, PLAN_REVIEW.md and the files of steps/ from the replan, `node autobuild/ab.mjs replan`, `resume`, `next`. Until S08 is done, tools/kpi/sites/kws9.mjs and its test are red: they import what only our stand-in had. TWS18 lands in `main` only after TWS7.

- **1 (Fable or Opus)**: as above with the new ids. Rows for `autobuild/FABLE_OWED.md`:

```
| TWS18 | TWS18S14 | independent review of the rebuilt public door (own table and its rights, tickets for one endpoint, repeat, load), done on Opus at high | commits of TWS18S08 to S13 |
| TWS18 | TWS18S14b | review of the repairs to the rebuilt door, done on Opus at high | commit of TWS18S14b |
```

- **6 (TWS7S09, before TWS18S13b).** While the reviewer of TWS18S13 works: `git fetch origin claude/final-build-tws7`, and look for `TWS7S09: review` in it. There: `pause "TWS7S09"` before the gate of that review, `gate --wait 540`, then the second merge of procedure 0 with that commit in place of 7a283f8b6 (`--theirs` for `tools/kpi/sites.mjs`; for `pnpm-lock.yaml` only when it conflicts; `pnpm install`), `resume`, `next`. Not there: still pause before that gate, and after it
  move TWS18S13b in autobuild/plan.json behind TWS18S14b, TWS18S14 depending on TWS18S13 and TWS18S15 on TWS18S12 and TWS18S13b, TWS18S13b on TWS18S14b; `replan`, `resume`, `next`: nothing in S14 and S14b needs the move, and `ticket` accepts the present place. Look again before the gate of TWS18S14b's review and merge then. Still not there: stay paused and look at every check-in; S15 and S16 name the final place.
- **2 (no MUST and no SHOULD from TWS18S14)**: grep in `autobuild/reports/TWS18S14.md`; delete TWS18S14b, set `depends_on` of TWS18S15 to TWS18S12 and TWS18S14.
- **3** holds as it stands.
- **4 (a red acceptance)**: TWS18S16a repairs, TWS18S16b is the acceptance again, its brief, `verified`, `says`, `KWS_STEP`, `K4_STEP` and the `step` of the KPIs with the new id.
- **5 (KWS9 (e) cannot be met on this machine)**: only when TWS18S13 reports BLOCKED with the control reading its brief asks for, and the control shows the same ratio as the door, or the rate is short although load, door and sign-in have a core each. Then `replan` with TWS18S13a on `opus` at `high`, brief of S13, in whose checks and in those of TWS18S16 the full KWS9 runs **without** `--gate`, `load` falls away, and
  `--parts abcd --gate` and `says … 'KWS9 (e) missed:'` are added. The reading stays a miss in autobuild/kpi.json and stands as one, with both readings, in docs/BUILD_REPORT.md, in docs/HUMAN_TODO.md (to be read again on the host) and in the closing message. No number of the target changes.
- **While KWS9 runs** (gates of S13, S14b, S16; about 30 minutes in S13 and S16) nothing else runs on the machine, no verify of another worktree either.

### The critic of this replan (Opus at high, 23 December 2026)

| # | | What was done |
| --- | --- | --- |
| 1 MUST | applied | `addressTrust` absent is `perAddress.max`: no limit the caller did not write. S10 |
| 2 MUST | applied | `countDoor` works in the client app and never fails silently. S10, S15, S16 |
| 3 MUST | applied | What a trial gates is written down, so the one-minute run of S14b can pass. S13 |
| 4 MUST | applied, small | `drivers.ts` with the two samples; a name in `DOOR_RULES` without a driver is red in `rules.test.ts` and in KWS9 (d). S11, S13, S15, S16 |
| 5 | applied | Own issue time, `command` other than the id spares the wait, an expired ticket hands `command` on. S11 |
| 6 | applied | 2 statements at once, 100 waiting, then `DoorUnavailable`. S10 |
| 7 | applied | A check in the process before the first statement. S10 |
| 8 | applied | TWS8's rule read with and without robots; the text above corrected. S13 |
| 9 | applied | S12 on Opus at high, and the spec's question on memory and time put to its reviewer. S08 is one adapter in one folder now and S13b only a move: Sonnet, with an Opus review |
| 10 | applied | Procedures 0 and 6, the mode `merged` as a check, the line for the chain in S16 |
| 11 | applied | `perSite` only marks: said in the type, docs/DECISIONS.md, the HOWTO, P7 of S14 and the message to the callers |

### Checks of this plan

`node autobuild/ab.mjs validate`: no error, three warnings (milestones M2, M5 and M6 have no step of kind `integrate`): S13 measures and S14 reads the door as a whole; M2's parts have one owner folder and its new step runs all its tests. Every new or changed mode of `autobuild/steps/tws18-checks.mjs` was tried in a throwaway clone in which the merges of procedures 0 and 6 were made by these very commands (TWS7S09 made up), a passing and a failing case
each: `scope`, `kept`, `docs`, `findings`, `probes`, `repaired`, `load`, `merged`, `ticket`; of `ticket` at its new place the part that needs vitest was not run (no node_modules).

### TWS18S13a, added on 23 December 2026

The review of TWS18S13 found that the verdict of KWS9 (e) lies within the noise of the build machine (1.031, 1.0498, 1.116, 0.985, 0.951 for the same code). TWS18S13a makes the reading finer and gives it an interval; the target, the load and the ten minutes stay. In procedure 5 read TWS18S13a for TWS18S13: it applies when TWS18S13a reports BLOCKED because the spread cannot be brought down here.
