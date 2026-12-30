# Plan review of track T20D (public links)

One round, 24 December 2026. Three read-only critics (`opus` at `high`): completeness and architecture (C), step design (S),
model, effort and cost (K). The planning agent checked each finding in the code at `96e388662` before applying it. 34
findings: all applied, some in the form the track session settled; none was wrong. Before it, an independent threat reading of
the portal (21 items to handle, 18 to pin) had gone into the briefs.

Step ids changed: T20DS02 → T20DS02a, T20DS02b; T20DS04a → T20DS04a (limits), T20DS04b (request); T20DS04b → T20DS04c (data). The
critics' texts use the old ids.

## Completeness and architecture

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| C1 | MUST | A new feature key joins the test plan unless `testing.ts` excludes it, and that file was outside the step | True (`TENANT_FEATURES`). T20DS03a owns the exclusion; it, `billing/support.ts` and the list in `contract.test.ts` are named; a gate line looks for the first two |
| C2 | MUST | `covers` does not see `export` when the link role refuses it | True (`namedOf`, `allowsRaw(wanted)`). `creatorCoversLinkRole` in T20DS02b asks twice, once without the role's own `export` entry; the write of T20DS03a uses the same function; tests in both |
| C3 | MUST | Hiding fields that name members came after the frozen clause | The hiding is part of the composition in T20DS02b, before `portalPolicy`; the clause says so and names the three null ids. T20DS04c keeps the row, the query and the notice |
| C4 | MUST | The portal switched off should not revoke links | Settled: it ends no link, they are `suspended`. No `endLinks`, no change of `portalSettings.set`, no lock in creation. Gate document, T20DS03b, T20DS04b, T20DS05 and T20DS07 say so |
| C5 | SHOULD | One bucket for all link requests lets anybody hold off a tenant's links; the busy branch of `state.ts` charges the members' bucket | True. T20DS04a: per tenant and address (600), a tenant ceiling behind it (6,000), both always acting, the busy branch included. The order (look at the ceiling, address, ceiling) also bounds how many buckets a flood adds to the shared store |
| C6 | SHOULD | Single sign-on with default roles passes `clearLeftRoles` by | True (`giveRoles`). One revoking function, called from both; `sso/membership.ts` owned; three named tests; the time between the two writes of a directory removal is a residual of T20DS05 |
| C7 | SHOULD | `active` for links that answer 404 | `suspended` covers the record too; the row gets `suspendedBy` |
| C8 | SHOULD | `options` says neither what is exposed nor why a role cannot be used | `shownTypeIds` and `unusable` in `linkChoices` and `options`; `create` returns `shownTypeIds` |

## Step design

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| S1 | MUST | As C1 | As C1 |
| S2 | MUST | A browser suite closed by the time rule still fails `--floor` | True. New command `floor`: it excuses only a suite whose entry timed out and whose "Missed on time" line this gate wrote |
| S3 | MUST | `report.mjs --extras` is red today | True: run again, the same 8 errors. T20DS07 may bring exactly the rows it names in line |
| S4 | SHOULD | `suite` could pass a red case or read an old entry | The entry must be of this run, and red output in the kept tail fails. `kpi:k1:selftest` has its own pattern: it plants leaks, so its normal output holds "38 cases, 6 failed". The DECISIONS sentence is reworded |
| S5 | SHOULD | KP4 counted any three titles | `kp4` asks for the three exact titles as passed cases; T20DS04c keeps them in `links.test.ts` and its gate looks |
| S6 | SHOULD | The K6 baseline is not of the start | The track session measures K5, K6 and K7 on the base; see the rules below |
| S7 | SHOULD | T20DS02 and T20DS04a are each more than one step | Split as settled |
| S8 | SHOULD | T20DS04a waits for T20DS03b without need | T20DS04b waits for T20DS02b, T20DS03a and T20DS04a; T20DS05 waits for T20DS03b too. The cases of a revoked link write the row |
| S9 | SHOULD | `giveRoles` and `test/sso` missing in T20DS03b | In "Read", "Owns", `Ways out:` and the gate |
| S10 | SHOULD | The gate of T20DS05 leaves out code it may repair | Second test line: procedures, limits, scim, sso, auth (1,800 s) |
| S11 | SHOULD | A reviewer's change needs no full verify | `report` asks for the line in the review report when the review left changes of product files, tests or tools |
| S12 | SHOULD | T20DS01's claim on archive and deletion is not in its gate | `export-delete` and `lifecycle` are in its test line |
| S13 | SHOULD | The full verify stood late in T20DS06 | Directly after `--only check`; K3 and `test:e2e` last |

## Model, effort and cost

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| K1 | MUST | Builds climb to fable at attempt 3 | True (the planner's report had said 4). `max_attempts` 2; T20DS01 writes the DECISIONS line |
| K2 | MUST | Three more ways to fable | Rules below |
| K3 | MUST | T20DS01 on too small a model | `opus` at `high` |
| K4 | MUST | T20DS02 changes the shared cache and runs no isolation check | The four isolation files and `packages/server/test/portal` are in the gate of T20DS02b |
| K5 | SHOULD | Gates leave out files their step may change | T20DS05 as S10; T20DS04c runs `procedures/portal-links`; T20DS01 runs `k1.test.ts` |
| K6 | SHOULD | As S11 | As S11 |
| K7 | SHOULD | The gate document contradicts the reviewer's own rules | It says that it replaces rule 4 and the prompt's verify sentence |
| K8 | SHOULD | Builders run the wide suites twice | Item 1 of "The full verify": they are proven by the full verify and the gate |
| K9 | SHOULD | The same tests twice in one gate | Removed only where another command of the same gate runs them: isolation files beside K1 (T20DS01, T20DS04b, T20DS04c, T20DS05), `test:contract` where `pnpm test` runs the same folder (`tools/contract-pending.json` is empty) |
| K10 | SHOULD | As S13 | As S13 |
| K11 | SHOULD | T20DS07's gate runs tests that do not read its documents | The three that read `docs/HUMAN_TODO.md` are added. The five others stay, because no other command of that gate runs them |
| K12 | SHOULD | T20DS05 and T20DS07 read too much | They read only named report lines, by `grep`; large files by heading |
| K13 | SHOULD | No path for the 70 % rule | Rules below |

## Second reading, 25 December 2026

Two adversarial readings of the briefs against the code, while T20DS01 was being built. The planning agent checked each finding in
the code; all are applied, none was wrong. T20DS01 is untouched. No check was dropped; the gates gained the case names in quotes.

| No. | Step | Finding | What changed |
|---|---|---|---|
| F1 | 02b, 04c | Leak: `TEXT(owner)`, `created_by`, `updated_by` in a computed field give a member's id, `hiddenAt` never hides a system name | Such fields are hidden in the composition, by `planFormula` with these names hidden; clause; "a computed field that names owner, created_by or updated_by is hidden from a link"; 04c proves it on `values` |
| F2 | 02b, 03a | `linkChoices` knew no record, so it called roles usable that `create` refuses | `linkChoices` and `portalLinks.options` take `recordId`, one read per role; "a role that reads the type and not this record is unusable", "options refuses a record the caller cannot read or export" |
| F3 | 02a | A `multiReference` knows only `hasAny` and `hasAll`, so no such line could be tied | `hasAny` with the record alone and `hasAll` with it are tied; two named cases |
| F4 | 02a, 02b | A type read only `via` an untied type shows nothing, yet stood as `ok` and as shown | 02b closes it: `role_cannot_read` for the linked type, else `leftOutTypeIds`; named case; the cost is in 02a's DECISIONS line |
| F5 | 02b | The faults of `linkChoices` without a chosen page were not said | Every page is judged as if chosen; usable with one page that works; `unknown_page` and `page_has_no_record_param` defined; "a role whose home page has no parameter is usable with another page" |
| 1 | gate document, 04b, 05 | Other processes see the portal switched off only after 30 s | Settled: `enabled` is read in the link's own statement, no cache; "the portal switched off is seen at the next link request in every app" |
| 2 | 03a, 03b, 07 | A link could not be revoked in the read-only stage | Settled: `revoke` is feature `core`, `lockExempt`; "a link can be ended in every payment stage and with the features off" |
| 3 | 04a, 04b, 05 | The 404s differ in `RateLimit-Limit` | `rate.perLink` is in the headers of its own refusal only (named case); 04b compares the value; that the time is not equalised is written down |
| 4 | 04b | "One statement more" cannot be met | Two: the settings of the read and the read of the record |
| 5 | 03a | A form's "1 hour" arrives as less than an hour | 30 seconds of tolerance at both ends |
| 6 | 03a | Page and parameter could be of an older version than the role; `Delegation` exposes no roles | Loaded inside `withDelegation`'s function, before the transaction, one version; "a publish between the checks and the write leaves no link that cannot open" |
| 7 | 03b | `expired` by the process clock could contradict the request | `expires_at <= now()` in the list's statement |
| 8 | 03a, 03b | `billing-stage/matrix.test.ts` lists every read by name and goes red | Its list gains `portalLinks.options` and `portalLinks.list`; both steps own the file already |
| 9 | 03a | `note` with a NUL fails in the database | Trimmed, empty is null, at most 200, `unstorableText` is `invalid` |
| 10 | 04b | `rate.perLink` is charged after the query, so "an empty bucket" was untrue | "an empty address or tenant bucket is 429 before any query names portal_links" |

## Warnings of `ab.mjs validate`

- T20DS04b (18), T20DS04c (13) and T20DS05 (15) have more than 9 "Done when" items: each item is a named case or a residual to
  write down, not a piece of work. The T20DS04 steps are one stage each and already the result of splits.
- The last step is not kind `accept`: the documents write up the readings of the acceptance, as in T20A, T20C and T20E.
- Milestone M1 has no `integrate` step: T20DS04b to T20DS04d are where table, access, creation and limits meet, tested through
  the API in `links.test.ts` and K1; T20DS05 attacks the whole.

## Rules for the track session

Builders and reviewers do not read this file.

1. **Start.** Merge T20C's main first. On that base run `pnpm kpi:k5`, `pnpm kpi:k6` and `pnpm kpi:k7`, each alone, and commit
   `autobuild/kpi.json` **directly before** the plan commit: `t20d-checks.mjs` compares with the parent of the commit
   `autobuild: plan for erp-final-T20D …`.
2. **No build on fable** (K2). `max_attempts` 2 closes the ladder. Besides:
   - never run `ab.mjs retry`: it puts the build on the top model. After `STATUS: BLOCKED` or a spent step use `replan` with the step on
     `opus` at `high`, or `block`;
   - the agent that rewrites a brief ("Rescue", "Milestone refresh" in `autobuild/ORCHESTRATOR.md`) runs on `opus` at `high`, not on "the
     strongest model";
   - a third review try goes to the top model. For T20DS07, whose review is `opus`, do not start it: stop and report it. For the
     other steps the review is on fable anyway.
3. **Fable usage near 70 %** (K13; `autobuild/COORDINATION.md` section 13). The action always names the planned model, and after a
   pass the next step is issued at once, so:
   1. run `ab.mjs pause` while the current review runs, then gate it;
   2. with no step in progress, set the next step's `"review": { "model": "opus", "effort": "high" }` in `autobuild/plan.json` and add its line to
      `autobuild/FABLE_OWED.md`;
   3. run `replan`, then `resume`.
   Write `autobuild/FABLE_OWED.md` only between steps: during a step the check `files` fails on it.
4. A replanned step keeps its id plus one letter (`T20DS03aa`): `t20d-checks.mjs` then knows its paths.

## After the review (track session)

The base's own `pnpm verify` took 2,802 s on this container (2,368 files, 96,849 tests, all green, commit 96e388662), over
the 2,400 s planned for it in T20DS06. No limit was raised: the gate of T20DS06 runs typecheck, lint, check and the test
phase in GitHub's three shards, one after another. The unsharded run is part of the closing (`autobuild/CHAIN.md`, step 6 c).

## Third reading, 25 December 2026

One reading of the briefs 02b, 03a and 04c by an agent that had not seen the work, while T20DS02a was being built. The planning
agent checked each finding in the code; all seven hold and are applied. T20DS01 and T20DS02a are untouched. No check was dropped.
02b had grown past one step, so the trimming of a link's configuration, with its cases, moved to 04c, where a link first reads one.

| No. | Step | Finding | What changed |
|---|---|---|---|
| 1 | 02b, 04c, 05 | Leak: a default such as `TEXT(created_by)` or `TEXT(CURRENT_USER())` stores the creating member's id in an ordinary field | One function judges computed fields and defaults; a call of `CURRENT_USER` counts; "a field whose default gives a member's id is hidden from a link"; 04c proves it on `values`; what no rule can see is in the clause and among the residual risks |
| 2 | 02b (clause), 04c | Leak: filters and show-when conditions keep a member's id, because system names are never hidden for views and pages | 04c takes them out in `portal-link.ts`, with `trimBlocks` and `pageHead` of `resolve.ts` (only exported; the file joins 04c's paths); "a link's configuration names no member", "a page that names a member at its root is unknown_page, in linkChoices too"; the gate of 04c gains these titles and the contract tests of `packages/config` |
| 3 | 02b | The list of hidden fields was kept per version, but made with one role's hidden fields | Made with the three names and the `user` and `orgUnit` fields only; "the fields hidden for members are the same whichever role is asked first" |
| 4 | 03a | "Starts again" needs a version that a refusal does not have, and `ConfigMoved`, which is not exported | No loop of its own: `stillPublished` throws and `withDelegation` runs again, at most 5 times |
| 5 | 02b | The closing ignored a branch's own false condition | Such a branch goes too; the case of the untied type covers it |
| 6 | 03a | One case contradicted "in neither list" of 02b | `unusable` holds only portal roles that read the type |
| 7 | 02b | The kept judgement of the creator could mix tenants | A `WeakMap` on the loaded version; "two tenants with the same role and type ids never share a judgement" |

## Fourth reading, 25 December 2026

One reading of the briefs 03a to 05 against the built code (6bb0ccfa6), by an agent that had not seen the work. The planning agent
checked each of the 13 findings in the code; all hold and are applied. T20DS01, T20DS02a and T20DS02b are untouched; where 02b or a
comment in `portal-link.ts` says that T20DS04c trims the configuration, it is T20DS04d now. No check was dropped: those of the
configuration moved with it.

**The split.** T20DS04c keeps records, files and the nulled ids. The trimming of a link's configuration is T20DS04d (opus high, review
fable high), and T20DS05 depends on it. Until then `portal.config` refuses a link: `401` in T20DS04b, the uniform `404` in T20DS04c.

**Lists of what may stand.** T20DS04d states what a link's configuration may hold; everything else goes. A new top-level part, block
setting or action kind is closed by itself and turns a test red until it is put on a list. The lists are in
`packages/config/src/link-config.ts`; the blocks are compared in `packages/blocks/test`, since `@erp/config` cannot import them.

| No. | Step | Finding | What changed |
|---|---|---|---|
| 1 | 04d | A condition `user.id eq <member id>` names none of the words looked for | `user.id` counts like the three system names; besides, an id may stand only when it is the id of something the configuration holds, so a member's id goes wherever it stands |
| 2 | 04d | A page variable's `initial` may be a member's id | `initial` only for text, number, boolean and date, never for `id`; ids in a text go by the same rule |
| 3 | 04d | Actions keep ids of other pages and workflows; one action naming a member removed its whole block | Only `setVariable` stays; each action is judged alone and its block stays; `defaults` of a form go |
| 4 | 04d | Blocks over a type the link does not read stayed | Such a type's id may not stand, so the block goes; `targetTypeId` of a shown field is the stated exception, and the clause says so |
| 5 | 04d | The messages of a type's rules stayed | Record types without `rules` |
| 6 | 04d | A view that goes leaves a block that names it | No views at all: no setting of a portal block names one today, and one that does is on no list |
| 7 | 04d | `columns` or `sections` became empty, and the block faulty | The table marks required lists; a block left with an empty one goes; "every list a portal block needs is marked" |
| 8 | 04d | A page left without blocks was still offered | It is `unknown_page`, in `linkChoices`, `create` and every request |
| 9 | 04d | "The function of T20DS02b" had no name and was not kept | `memberJudge`, kept in `VersionFacts` |
| 10 | 03b | "At most one read per link" cannot be reached | At most two (the published version and the record), one link after the other |
| 11 | 03a | `creatorCoversLinkRole` takes roles after their tag rules are expanded | The bodies come from `loadConfigInput` and `rolesOf`, as in `delegationOf`, never as stored |
| 12 | gate, 04b (clause) | Features and tenant state come from a cache of 30 s; gate and clause said "never from a cache" | Both say what is read on each request and what may be 30 seconds old; the clause changes in T20DS04b, which builds the request path, with its CONTRACT line |
| 13 | 05, 07 | The search in the reports misses the heading `## Deviations:` | Both read that section too |

## Second reading of the built `restrictRecord`, 25 December 2026 (Fable, without the first review's text)

One finding, low, proved by a script: taking parts away from a rule the store refuses for its size can make it allow. It is in
the brief of T20DS05 with its three cases and three more tests. Nothing calls the function before T20DS03a. Otherwise it holds
(60,000 random policies, none wrong).

## Fifth reading, 25 December 2026

One reading of the brief T20DS04d against the code (f07de312a), by an agent that had not written it. The planning agent checked each
of the 8 findings and both notes in the code; all hold and are applied, in T20DS04d and its plan entry only. No check was dropped;
three titles joined its gate.

| No. | Finding | What changed |
|---|---|---|
| 1 | Tabs whose blocks have gone keep their labels, which name types the link does not show | From the leaves up a tab with an empty slot goes, then a block with an empty required list, also when the portal resolution emptied it; "a tab with nothing left in it goes" |
| 2 | Slots no tab names, and blocks under a block that draws none, are sent and never drawn | `children` only under `text` and `figure`, `slots` only under `tabs` and named by a tab; "blocks that nothing draws go" |
| 3 | A new member of a block node, parameter, variable or nested part of a field passed both tests | All are named in the lists and in the test; `autoNumber` is left out, because it may name a hidden field |
| 4 | By the wording every block's own id went | An id of a block of the page may stand; a node's own `id` is not judged |
| 5 | "Still parse" let a trimming lose words or a filter | Full settings equal what went in but for `defaults`; "an ordinary page of a quote with its lines comes out as stored but for its actions" is a gate title |
| 6 | An old case compares the access given to `reads` with that of `loadLinkAccess` | `linkChoices` gives `reads` the access with the configuration of the first usable page |
| 7 | Ground (5) of the clause did not know a page of which nothing is left | It gains that condition, in the clause change of T20DS04d |
| 8 | `mode` of a form has the default `edit` and may be absent | A form without `mode` stays |
| Note | The clause promised more than the rule | It speaks of ids in the page and in show-when conditions; an id typed into a field's name or an option's label is out of scope |
| Note | At a block's second version the test would ask to remove paths stored pages still use | Such a path stays in the table, marked |

Carried in besides: what is built for a link is kept in the `VersionFacts` of its version object, so never longer than that object;
"had blocks" is judged by the page as stored, since an author's empty `children` looks like an emptied one.

## The start the KPIs are compared with, after the merge of main (25 December 2026)

`main` b0f3c081f (with T20C) is merged. Its own client shell is 3.6 kB larger than the readings taken before, so K5, K6 and K7
were read again right after the merge (the commit "T20D: K5, K6 and K7 after the merge of main") and `t20d-checks.mjs start`
compares with those. `t20d-checks.mjs k3` compares with the merge base with `main`, which holds no code of this track. No target
and no allowed difference was changed.

## Corrections after T20DS03a (25 December 2026)

- T20DS03b and T20DS07: `AWAITING_SECTION_10` of `packages/api-contract/test/contract.test.ts` gains `list` and `revoke`, then is
  emptied when ARCHITECTURE section 10 gets its row. T20DS07 may change that one test file; every other path of `packages` stays
  protected by name.
- T20DS05: an independent reading (opus, high) of the hand-merged portal tests found two checks of "T20C attack 23" in
  `signin.test.ts` that `main`'s version no longer makes. The step puts them back; nothing else was lost.

## Hand-over (kept current by the track session)

**State on 25 December 2026, 21:00 UTC: paused for the account's weekly limit (reset 31 December, 13:00 UTC).** 9 of 12 steps are
done. T20DS05 is half done and committed as WIP, not reviewed; no agent runs. What ran and what is open:
`autobuild/reports/T20DS05.progress.md`. Not run on the WIP: K1, K2, the full verify, the review. Open findings: T20D-F2, T20D-F3,
T20D-F4, T20D-F5.

Next: `node autobuild/ab.mjs takeover --lean`, `watchdog trig_012EBHb8aCwVo5VG1U2JofVZ`, `start`, then the printed builder for
T20DS05 (attempt 1). The loop kept the step's start commit, so its review covers the WIP commit too. The gate's `files` check sees
uncommitted files only: the paths of the WIP commit were read against the step's list by hand on 25 December and are inside it. Then
T20DS06, T20DS07, and the closing with one merge of `main`.

- The state of the run is `autobuild/state.json`; the next command is always `node autobuild/ab.mjs start`, then the loop of
  `autobuild/ORCHESTRATOR.md`. Check-in: `trig_012EBHb8aCwVo5VG1U2JofVZ`, minute 52.
- The merge of T20C (96e388662) was reviewed on Fable: PASS, `autobuild/reviews/T20D-merge-T20C.review.md`; repairs 9e65e203d.
- A builder's full verify runs detached (`.tmp/<step id>-verify.log`) and may end after its agent was stopped: read the log first.
- T20C landed on 25 December 2026 (pull request 138, b0f3c081f) and is merged here in `main`'s form. It has no `portal:rate`
  entry in `tools/accept/suites.json`, so nothing is left for the closing merge to take; the keeper adds it when there is room
  (`docs/DECISIONS.md`, "T20D: merge of T20C before it lands").
- 25 December 2026, 07:55 UTC: T20DS01, T20DS02a and T20DS02b are done and reviewed on Fable. main b0f3c081f (with T20C) is merged. T20DS03a is done; T20DS03b is done (its review's open point, a creator who is no member but holds roles, is in the brief of T20DS05); T20DS04a is done; T20DS04b is done; T20DS04c is done; T20DS04d is done; T20DS05 is next.
  Continue: `node autobuild/ab.mjs start`, start the agent it prints.
- T20DS02a's review changed one rule: a `via` branch whose own condition is refused denies the whole rule (`linkedRule` in
  `packages/permissions/src/portal.ts`, design 4.5). A builder of T20DS02b follows the code there where a brief says "the branch goes".
- Fable: the review of T20DS02a was started at 74 % of the week's Fable usage, over the 70 % ceiling of `COORDINATION.md` section 13
  (the figure had not been read again). Read `usageScopes` of the newest `rate_limit_event` before every Fable review; at 70 % or
  more use the path of "Rules for the track session".

## After the merge of main on 29 December 2026

- `main` 5067f0a71 is merged (`autobuild/reports/T20Dmergemain.md`). The briefs of T20DS05 to T20DS07 say what changed.
- T20DS06: the test phase runs in GitHub's eight shards (three before): the same files, no limit changed.
- K5, K6 and K7 are read again on `main` 5067f0a71 itself, in a checkout without this track's code, so that a loss made by the
  track or by the merge still shows. The commit keeps the subject `t20d-checks.mjs start` looks for. No allowed difference changed.
- The Fable review of T20DS05 covers the merge too (one review for the change of permissions).
