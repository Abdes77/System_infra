# TWS8: hand-over

## State on 2 January 2027 (chain F; read this part first)

Forms on a website whose entries become leads (part 45, go-live list 2). `NOTES.md` has every ruling with its time, the newest at the end.

| Step | State | Commit |
| --- | --- | --- |
| S01a, S01b, S02, S03, S05, S02n | closed | 7bc5c77e7e and before |
| S04n Reading, deciding, telling | closed: built, reviewed (five faults repaired), both gates | 9b6795e8e8 |
| Main cd920b8bac merged | done | the merge commit after it |
| KWS8 of the second machine (a702e5a2de) | files taken in; to be run again on this code | the commit after the merge |
| **S06n Measured, and once through a browser** | **issued, in work**; its open work is `S06n-open.patch` beside this file (see below) | |
| S07n The attack and the review over the whole range | after S06n | |
| S08n Acceptance and documents | last | |

No pull request is open. `sites.forms` is off and stays off.

### Another session or chain goes on here

1. `git checkout claude/final-build-tws8-f`; `pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`.
2. `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs next`: it names the step and the agent. Push only to this branch; a track never merges itself.
3. **If S06n is still open** (its row above, and autobuild/state.json): `git apply autobuild/handoff/TWS8/S06n-open.patch` before the builder starts, and tell the builder that what is there is its predecessor's work, to be read, finished and proved, not built again. The patch belongs to e321c69015; it holds code alone, no report. If S06n is closed, the patch is gone or of no use.

### What S06n still needs

- The report autobuild/reports/TWS8S06n.md (the brief names its lines), with the full path docs/contracts/permissions.md, whose §2.18 the step changes.
- Three runs of `pnpm test:e2e e2e/sites.spec.ts` in a row, and the time the addition costs (under 10 s).
- KWS8 green with both seeds on the code as it is at the end (seeds 20270101 and 424242, about 7 and a half minutes each; readings of 2 January are in docs/KPI_LOG.md of the patch).
- The whole verify between build and gate: `bash autobuild/handoff/TWS8/verify-run.sh S06`, detached, nothing beside it, not across midnight UTC, about 90 minutes. It is the first whole verify on the merge of main cd920b8bac. Then `node autobuild/ab.mjs gate --wait 540`, again and again until it answers.
- The review (opus, high). Tell the reviewer that the step begins after e321c69015 (`git diff e321c69015 <built>`), not at the base the script names, for the merge of main lies between; that the step narrows the store of sites/entries/records.ts to the kinds of record of the tenant's offer (permissions.md §2.18) and makes the forms a number is searched by from the parsed number, and that no stored key may change by it. A change of code voids the whole verify.
- **Before the closing gate of S06n: `node autobuild/ab.mjs pause "plan of S07n and S08n"`.** The gate then closes S06n without issuing S07n, and the plan can be changed: see the next part; then `replan`, `resume`, `next`.

### S07n, and how its plan changes before it starts (order 1574)

- In autobuild/plan.json the eleven shard checks of S07n are replaced by one that proves a whole green GitHub run of ci.yml on exactly the closing commit. ci.yml runs only for a pull request or main, so a draft pull request is opened for it first; it does not join the lane by that. The gate keeps the step's own checks, typecheck, lint, check and every test file that names what changed. If the proof cannot be had before the gate commits, leave the shards as they are: that is the safe way, about 90 minutes more.
- Its brief gets these tasks besides what it says:
  1. `sites.entries.tell`: one waiting run stands for all. Today each new lead queues its own run. Measure it with many leads on a day that is over its limit, before and after; several processes at once; the figures for staff end up right.
  2. packages/site/src/parts/form/forbidden.ts: the list of what a form may not ask for (sign-in, bank, card, identity papers) is tried with other wordings and ways of spelling, in both languages, and with harmless sentences that must pass; then widened at the cause, each with a case.
  3. The page of a refused sending while the database is silent: what a flood costs when nothing is kept yet.
  4. A person with very many entries or leads under one address: what the search costs and that an entry which is not finished waits for a person.
- The review reads the whole range of the track (from 213ab6694f) on opus at high. The Fable review is owed: add the row to autobuild/FABLE_OWED.md.
- Details of points 1, 2 and 4 that are not repaired yet are not written here, for the repository is public; the chain session has them, and the attack finds them anew.

### S08n

As its brief says: documents from the code, K1, K2, K4, KWS8, `frozen --reviewed`, `e2e-gate --reviewed`, the whole browser suite once (`test:e2e` was at 2,378 of 2,400 s), the whole verify `verify-run.sh S08`. Then the closing by autobuild/CHAIN.md, step 6: archive the run files, delete autobuild/specs/TWS8 and this folder's patch, merge main (check `rule_of_restore` against T12H's 4588 and TWS3's 3818, and packages/server/src/sites/visits/keep.ts once TWS3 is in), the pull request, "ready" to the chain session with the Deploy line.

### Conditions before `sites.forms` may go on for anybody

1. S06n closed (two repairs in it).
2. One waiting run of `sites.entries.tell`, measured (S07n, 1).
3. The wider list of what a form may not ask for (S07n, 2).
4. The independent review over the whole range, and its repairs; the owed Fable review.
5. TWS3 (consent) as part 45 orders it, and the erasing of a person by T12I/T12H calling `eraseSitePerson`, which nothing calls today.

**Deploy line so far:** tenant migrations 3817 and 4510 first, then the apps; no new variable; `sites.forms` stays off.

The rest below is the hand-over of 1 January to chain E, kept for its details.

---

# TWS8 to chain E: hand-over (1 January 2027, order 1420)

**Superseded at 13:00 UTC (orders 1473, 1479): the track stays with chain F and goes on here.** Main with TWS1 is merged (2b0ea2c34f); the rest below still tells where things stand. The review over the whole range runs on Opus, and the Fable review is owed.

Forms on a website whose entries become leads (part 45, go-live list 2). Read this, then `NOTES.md` (every ruling, with its time), `NOTES-B.md` (the second machine's), `DIFFERENCES.md` (specification against code, lines in other tracks' files), `FACTS.md`. The rules of the run: `autobuild/ORCHESTRATOR.md`; of the track's end: `autobuild/CHAIN.md`, step 6.

## Where it stands

Branch `claude/final-build-tws8-f`; its tip is the head to take. **Both halves are joined in it** (the merge of 7fc089a13f, the second machine's closed head; only `plan.json`, `state.json` and the end of docs/DECISIONS.md conflicted, no line of either side is lost). On the merged tree typecheck, lint and `check` are green, and the tests of `packages/server/test/sites/entries` and `packages/site/test/parts` (681). **Not run on it:** the rest of the tests, K1, K2, a whole verify. TWS1 and main are NOT merged. The run is paused, no step is open, no server and no agent runs, nothing is unpushed.

| Step | State | Commit |
| --- | --- | --- |
| S01a The table of entries | closed: built, reviewed, both gates | cc18ecabdb |
| S03 The lead | closed: built, whole verify green (174,847 passed), reviewed, both gates | 596e2a45c3 |
| S05 Erasing | closed: built, reviewed (one fault repaired), both gates with the eight package parts | 72f866bc4c |
| S01b A form on a page (second machine) | closed: built, reviewed, both gates | 4de466cc8a |
| S02 The part `form`, whole (second machine) | closed: built, reviewed, both gates | 785eb61f8c |
| **S02m The two halves together** | **next**; the merge itself is done | |
| S04 Reading, deciding, telling | after S02m | |
| S06 Measuring (KWS8) and the browser test | after S04 | |
| S07 The attack, with the one Fable review over the whole range | after S06 | |
| S08 Acceptance and documents | last | |

No pull request is open. No whole verify has run over both halves together.

## To go on

1. `pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`. A database that had an older 4510 (checksum not beginning 57737080b715) is dropped and built anew.
2. `node autobuild/ab.mjs takeover`, then `resume`. The run is paused on purpose.
3. **Before S02m is issued**, while no step is open, and after the joint that is done:
   - Merge TWS1. Its branch `claude/final-build-tws1-f` (2a4770d587 on 1 January, main a41261b5da inside) or main once TWS1 is in it. Merging main WITHOUT TWS1 gives over 40 conflicts that TWS1 has settled already; with TWS1's head there are ten: `autobuild/{SPEC,plan,state,kpi}` (keep ours), docs/DECISIONS.md, docs/contracts/permissions.md and its hash in tools/contract-frozen.json (the sentences of both sides; then a new hash and `- CONTRACT` line), packages/db/test/tenant-tables.test.ts, packages/permissions/test/contract/system-importers.test.ts, packages/server/src/sites/register.ts (lists: both sides). `pnpm install` after it.
4. `node autobuild/ab.mjs next` issues S02m.

While a step is open nobody edits `autobuild/plan.json` or `autobuild/steps/*`: the gate calls it tampering. This file and NOTES.md are free. A report begins with `STATUS: DONE` and has lines that BEGIN with `Refused:` and `For the chain session:`; run the step's first check before the gate and keep a copy of the report, for a new attempt deletes it.

**Whole verify** (S02m, S06, S08): between build and gate, detached, nothing beside it, not across midnight UTC: `bash autobuild/handoff/TWS8/verify-run.sh <S02m|S06|S08>`; about 75 minutes. The gate proves it with `verify-check.sh`. If the reviewer changes code it is run again. It builds `erp_test` anew.

**S02m, should it fail every attempt:** the script counts it as a replacement step and blocks it without a rescue, so correct its brief early.

**Before S07**: add `fable` to `models` in plan.json, set S07's review to fable, high, and replan. It is the track's only Fable review and reads the whole range from 213ab6694f. Tell it of the frozen clause (permissions.md 6.1, 6.2), of the check entry, and of the tests of TWS7 and TWS1 that were changed by ruling (list in NOTES-B.md, hand-over).

## What TWS1 and main change for the steps left

- `packages/module-registry` is there: S04 registers its two operations (its point 6), and `blocks-first` and `module-catalogue` are checks now.
- `packages/server/src/notifications/{kinds,notify,render}.ts` and `procedures/notifications.ts` have changed: `titleKeyOf`, `bodyKeyOf`, and more. S04's `openDetail` is planned against the older form; read them again before S04 and correct the brief.
- `packages/server-admin/src/fleet/*` has changed much (alert rules, tick): S04's rule `site_entries_stuck` follows the new form.
- `packages/server/src/sites`: `STYLE_LIMIT` and `PREVIEW_LIMIT` (600 a minute), `store.ts`, `health.ts` and `stand-in.ts` changed in S11b and S12. No signature we use was announced as changed.
- `packages/db/src/tenant-db.ts`: in a process with a statement limit a database that does not answer now ends the transaction with `NoAnswerError`. The form's route must answer such a person "try again", never "sent": a case for S02m.
- Migrations 4610 to 4613, 4710, 4730 and 5941 come with it; ours are 4510 (used) to 4514.

## Decided; not to be opened again

- Entry first, lead afterwards by the job. Lock order everywhere: person (advisory), visitor, lead, entry, outcome; several outcomes by id.
- Person keys are plain SHA-256 and hang on no secret of a process. No index on them (62 to 126 ms over 365,000 entries); the two indexes for a possible 4511 stand in NOTES.md.
- An entry whose lead could not be made stays `received` with an `error_code`; `failed` is an end without a lead.
- **The phone decides only when the entry or the lead has no e-mail, or both are the same; with two different e-mails a new lead is made.** Built in S04; the brief has the tests. The code of S03 still has the older rule.
- `packages/server/src/sites/entries/records.ts` is the one importer of the system policy: create, find by e-mail or phone, is it there, hold it, and `leadKeys` (hashes only). docs/contracts/permissions.md 6.1 and 6.2; part of the Fable review. Anything more needs a ruling.
- The entry of `clean-job.ts` in tools/checks/assistant-actions.mjs was made by an independent reviewer (b4f3424fcb). Nobody changes a check of its own step.
- Part b of the lead job takes 2.1 s in one extreme case (an address that the text of all 100,000 leads holds), at most 55 ms (p95) otherwise. Accepted.
- A waiting entry that shares only the phone with an erased person is erased too.
- The same words sent again on purpose are a second entry; nothing is folded. The thanks on a page with two forms are those of the first.
- packages/site/src/client/ticket.ts is TWS7's, but its ticket on a 429 is repaired here, in S02m, with a test.
- What was sent is shown in a notice only when it is opened, by a reader with `customize`; never in e-mail, push or the stored row. At most one notice a day for what waits.
- **The page "Enquiries"** is owed with TBLK2, TBLK3 and TBLK5 and is not needed for go-live. Nothing is hand-coded for it.
- `sites.forms` goes on for nobody before S05 is in: the privacy text promises its deletion.
- `test:e2e` stands at about 2,378 of 2,400 s: S06 keeps to ONE test in e2e/sites.spec.ts, every assertion that is there, and `removeSite`.

## Open

- The codes of `checkSite` have no texts for people yet; the screen that shows them needs one for every code. Arabic and Swedish words of the form were read by a second agent, not by a native speaker. Firefox and Safari were not tried.
- From S05: an entry whose lead a restore took back keeps its answers and is not cleaned away. S04 shows it without a lead; whether it goes after 12 months is open.
- For T12I: hold the record, call `eraseSitePerson` before the record is emptied or deleted, repeat the whole change on the code `entries_moved`, call it once more after the commit (head of `entries/erase.ts`).
- For TWS1: `sites.clean`, queued as an event and not by its schedule, may end after its first slice of 200. Read, not tried.

## Tasks and conditions from the last review (rulings of the chain session, 1 January 2027, 09:18 UTC)

Those for S02m, S04 and S07 stand in the briefs already. None of this is live: `sites.forms` is off and nothing is in main.

- **S02m** checks that `POST /_s/form` has a route limit like that of `/_s/ticket` (built in S02), that a refused request costs no database statement and draws no page, that the door applies the rule of Q45.811, and the limit on waiting entries. Without script a 429 of the route is a bare answer: make it a page of the site with a sentence, as the other refusals are.
- **S04**: an erasure follows the keys of the record and of its entries one step and no further, for the next step can be another person's entry. Entries that still wait are shown to the company, those at `lead_search` among them.
- **The visit on an outcome** (this track and TWS1 alike) leaves with the record when the record is removed for good, not when it goes to the bin. To be built for an outcome whose entry no longer names the lead; agree with TWS1 who does it.
- **S07** widens the list of questions a form may not ask; its brief says how.
- **T12I** searches the leads by e-mail and by phone before it empties the record, and again after the commit, beside the two calls of `eraseSitePerson`; one record in each change.
- **Before `sites.forms` goes on for anybody**: S04's rule for the phone and two e-mails is built, and S05 is in.

## Tests that were red once

Both in S05's closing gate, under load, and green on the gate's own repeat: `packages/server/test/sites/entries/store.test.ts`, "refuses to erp_admin another visitor …" (ours: it ran into the 5 s of a test; S02m divides it), and `packages/server/test/intake/sources/microsoft-harden.test.ts`, "everything that reads a text of the vendor takes it as quickly" (not ours, a measurement of time). `packages/server/test/print/outputs.test.ts`, "tries renderer_failed again", was red once in S03 and green alone.

## Deploy line, as far as built

Tenant migration 4510 first, then the apps (client, worker, website server). No new variable and no new start-up check from this track (the website server's `SITES_SIGNING_KEY` is TWS1's). `sites.forms` stays off. S04 to S08 may add to this.

## At the end

CHAIN.md step 6: archive the run files to `autobuild/archive/TWS8/`, delete `autobuild/specs/TWS8/`, merge main, verify, `test:e2e`, KPIs, pull request, "ready" with the `Deploy:` line and the deleted files read one by one. `autobuild/failed/TWS8S05.patch` is the first build of S05, replaced since; it goes with the archive. The track never merges.
