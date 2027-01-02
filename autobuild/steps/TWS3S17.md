# TWS3S17 · The attack, and the independent review

## Outcome

Everything built before TADI was attacked by somebody who did not build it, what was found is repaired with a test, and a second agent on the strongest model has read the crossing of tenants, sites and persons, and the write without audit, as docs/REQUIREMENTS.md section 12 asks before the merge.

## Read

- autobuild/SPEC.md, "Independent review", "Honest weak points", "Contracts"; docs/design/part-45.md section 13
- for each question below the files it names, not the whole diff; the review reports of S02, S04, S05, S06, S09, S12
- docs/contracts/tenancy.md 1.5, 2.1, 5.1, 5.3

## Owns

- packages/server/test/sites/consent/attack.test.ts (new): one named case for each question below, which stays
- repairs in every file this track owns; docs/THREAT_MODEL.md (a section of this track), docs/DECISIONS.md (end)

## Interfaces

From the steps before: For the reviewer: commit 9b5ca52750, made by the orchestrator after the gate, corrects one sentence of clause 5.1 in `docs/contracts/tenancy.md` (wording only; record line at the end of docs/DECISIONS.md). Judge it too, and list `docs/contracts/tenancy.md` by its full path in your report: is each of the three functions true of the code? GitHub run 53264442860 on c9ef5ae8c2 was green whole; the whole run for this step, its KPIs (KWS11, K1, K2) and the accessibility run are the orchestrator's after you: do not run them. You did not see the work: read the code before the report. What you find that is serious goes first.

From the steps before: the clock (chain session, 2 January 2027): this step is wanted closed by about 10:00 UTC. Begin with A1 to A4, B1 and B2, which decide whether anybody can be tracked against his or her will or seen by another company; then the repairs the notes below name; B4 and B5 last. A serious finding goes before everything: repair it, however long it takes, and say so in the first lines of the report.

From the steps before: from the review of the second merge: once visits are kept, the page views (`/_s/v`) water down the shares on which staff are told that websites fail (`sites_failing`, track TWS12), so a real failure is told later; and `sites_refusing` can be raised by one busy website without any robot, because `proof_needed` counts as a refused robot. Repair the first in the smallest way (page views are not counted among the requests of that share), with a case; for the second say with numbers whether our own rules of the door raise it, and repair it if they do.

From the steps before: KWS12 (S16, order 1598): a company waits up to 23.9 s (p95) for its page views to be counted, against a target of 5 s, while the work takes 0.09 s; the wait is the queue of packages/jobs. It stays NOT MET and holds nothing up. Do not tune it here; only say whether a stranger can make it worse for other companies.

From the steps before: from S14: A1 or B3 also tries the field `signal`: can it ever turn a refusal, or an answer nobody gave by hand, into tracking? And repair: on the page `/_s/c` a yes of somebody whose signal only scripts see is taken back by the next page, for that form has no `signal` field. Where scripts run on that page, let the script add it; without scripts nothing sees the signal and nothing takes the yes back.

From the steps before: a company with status `closed` runs neither the fold nor the cleaning, so a page view waiting at that moment outlives the promised 25 hours until the company is deleted (review of the merge of main). Close it in the smallest way that keeps the promise (for instance the cleaning also for closed companies, or their waiting page views deleted when they close), with a case.

From the steps before: load (review of S07): each arrival whose referrer is not one of our sites costs one look at the platform database, because unknown names are not kept. Weigh whether a stranger can slow the platform with it (3,000 a minute a site, and across many sites), and whether only names below SITES_DOMAIN and the own domains of this very site need the question at all.

From the steps before: to repair here unless it was repaired since: "only statistics" sent from a page whose version may no longer be shown gets 400, although for somebody who had allowed advertising it is a withdrawal, and a withdrawal works from every page (Q45.304, Q45.309; review of S06). The visitor keeps statistics, advertising goes, and the version is not asked; a case that failed before.

From the steps before: for the attack, from the review of S05: above the number of refusals an hour a refusal leaves no claim, so a yes with the same ticket that was held up and arrives AFTER it is taken as a first answer. Judge it: can a person who said no end as tracked this way, and if so, close it. Also try to fill the audit log with the answers of one known visitor from many addresses (S06 gave them a number).

From the steps before: Clause 5.1 of docs/contracts/tenancy.md: the sentence "From part 11 on they act on the event" means the three outbox functions and now stands behind `insertBeacon`; put the names in, with its CONTRACT line.

Answer each with a case or a proof, in a table (question, tried how, result, repaired where). **A** is read again by the independent review, **B** is final here.

- **A1 Crossing** (consent/visitors.ts, answers.ts, visits/route.ts, fold.ts): a cookie, a token, a ticket, a beacon, a version, a section, a visitor's id of one site, company or person used at another; the same ids in both; a site moved to another name; two hosts of one site; `among` (does a job ever run for a company nobody asked about); the claim with the ticket's words; and `DoorRule.young` (door/counters.ts, index.ts, rules.ts): is every other rule, and every endpoint of another track, exactly as it was; can `unasked` do more than write "not asked" from a country that does not ask?
- **A2 The unaudited write** (packages/db/src/site-beacons.ts, migration 4522, tenancy.md 5.1): every path to `tenant.site_beacons` in the whole repository, by search and by the catalog; whether `insertBeacon` can write anything else; whether the clause says exactly what the code does.
- **A3 `siteVisitors.*`** (procedures/site-visitors.ts, visits/figures.ts, consent/forget.ts): other roles, support, preview, key, assistant; what small numbers tell about one person.
- **A4 The seam `recordSiteStep`** (visits/steps.ts): the wrong company, a stranger's visitor.
- **B1 Before the yes**, where the law asks (client/*.ts, consent/routes.ts): does anything reach the device or the database, by script, without it, by a prefetch, a robot, a replayed request, an old kept page, a page of an earlier release with today's script?
- **B2 After the no** (consent/back.ts, visits/keep.ts): what is left in any table, memory, log, error report, audit row, event, queue payload, backup copy or export; whether a restore brings it back.
- **B3 The country** (consent/here.ts, country.ts, laws.ts): every way to be tracked from the EU without a yes; what a forged header does to somebody else (the answer must be: nothing).
- **B4 Load** (door/rules.ts, answers.ts, route.ts, fold.ts): what one address, one visitor and one site can make the database do in an hour; whether consent can use up the door's trust, to the harm of a site's forms; whether one network can use up a site's new visitors or page views, so that somebody else's yes is lost.
- **B5 What a person reads** on the question, on `/_s/c` and in the privacy text: is each sentence true of the code?

## Done when

- attack.test.ts passes, and `pnpm test packages/server/test/sites packages/server/test/isolation packages/server/test/security packages/db/test/contract packages/db/test/write-path`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has the table. A finding outside this track's files is not repaired in passing: it stands under "For the chain session:" without a recipe (the repository is public).

## For the reviewer

The gate of this step also asks GitHub for the whole green run of the steps before it (TWS3S13 TWS3S16) by autobuild/handoff/TWS3/github-green.sh, in place of a local `pnpm verify` (order 1574). Read that script and autobuild/SPEC.md, "Shared runs": can it ever say green for other code, or for a run that was not whole?

You are the independent review that docs/REQUIREMENTS.md section 12 asks for (on Opus at high by order 1420; the same questions are owed on Fable). You saw neither the work nor this step's. **Read and judge A1 to A4 only**, and for them do not check the table: ask the questions anew from the code and try what nobody listed. B1 to B5 were answered on Opus and are final. Repair what you find, with a case. Your report lists `docs/contracts/tenancy.md` by its full path and says in one sentence whether the exception of clause 5.1 is as narrow as it claims. If your account's Fable usage is above 70 % for the week, the orchestrator has this done on Opus and writes the line into autobuild/FABLE_OWED.md.

## Out of scope

The origins (S21), new features.

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S17: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

**This paragraph wins over what follows (2 January 2027, order 1574 and the order of steps S16, S17, S13).** Here only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S17` (KWS11, K1, K2); `pnpm verify` and the browser suite by GitHub's whole run on the commit that closes this step, asked for by the gate of the next. 

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S17`. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
  - `KWS_STEP=TWS3S17 node tools/kpi/sites.mjs --only KWS11 --gate`
  - `pnpm kpi:k1 --gate`
  - `pnpm kpi:k2 --gate`
