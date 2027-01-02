# TWS3S06 · Taking it back

## Outcome

Whoever said yes, or was never asked, can say no at any time, wherever the site can be seen, and afterwards nothing of the visit is left but the proof of the answers. Nothing written at the same moment can bring it back.

## Read

- autobuild/SPEC.md, Q45.309, Q45.303 (a cookie whose row is gone), Q45.304 (`consent-back`), Q45.318, "Contracts" (`back.ts`, Locks, Lists)
- packages/server/src/sites/consent/** (S04, S05), sites/visitor.ts, sites/testing.ts (`takeBack`: the order it proves), sites/outcomes.ts from `clearOutcomeVisitor` on, sites/keyed.ts
- packages/server/test/sites/outcomes.test.ts near lines 320 to 380 (how two changes are held against each other), packages/db/test/hold-lock.test.ts
- packages/server/src/procedures/records.ts or another place that repeats a change after a deadlock (`40P01`); if there is none, one retry of your own

## Owns

- packages/server/src/sites/consent/back.ts (new), answers.ts and routes.ts (the refusal of somebody who has a visitor); sites/register.ts (`siteSeamKeys`: the keys of `onTakenBack` as `back:<key>`), packages/server/test/sites/register.test.ts
- packages/server/test/sites/consent/back.test.ts, back-races.test.ts (new), packages/server/test/isolation/sites.test.ts (added cases); docs/DECISIONS.md (end)

## Interfaces

From the steps before: from S05 and its review. (1) The refusal of somebody who has a visitor is a 503 today: `state: "withdrawal"` in consent/routes.ts, a `TypeError` in `giveAnswer`; this step builds it. (2) A lost yes is taken back in the branch `reused`, before `askAgain`, and ALSO where a refusal (by hand or by the signal) is a replay (`again`) of a "not asked" whose reply was lost: the visitor of `visitorToken(site, ticket.command)`. A case for each. (3) The answers of somebody who has a visitor have no number of their own, so from many addresses they fill a company audit log that nobody can delete. Give them one: at most 20 changed answers an hour a visitor, counted with `countDoor` under a hash and never the id; above it nothing is written and the answer is `quiet`. A WITHDRAWAL, in whole or of advertising, is never counted, never refused and never delayed by it. Cases: the 21st yes writes nothing, a refusal after it works.

1. **`takeBack`** runs in the caller's change, in the order of Q45.309: the visitor's row `for update`; the leads of its outcomes; `consentTakenBack`; the list `onTakenBack` (empty until S20; read its keys first, and `siteSeamKeys` shows them); with `all` the beacons, visits and the visitor are deleted, else `marketing` false and the landing cut. False when the visitor is gone already: that is no error. It names no table of another track.
2. **The refusal**: one `commitChange` with `takeBack` and the consent row (basis `no` or `signal`), idempotent by the ticket's command; then `__Host-vs_v` ended and the refusal set. "Only statistics" from somebody who had both is `all: false`. A yes that comes late, with a ticket whose visitor is gone, and any repeat of a ticket used for a yes that was taken back, ends as the refusal: no yes cookie is set again. **A refusal with a ticket that was used for a yes** (its reply was lost, the browser has no cookie): `giveAnswer` answers `reused`; before the route asks again it takes back the visitor of `visitorToken(site, ticket.command)`, if there is one, in one change with its consent row. Only the browser that has the ticket can do so, and only to its own visitor.
3. The locks are taken in the one order of the spec. A deadlock or a serialisation failure is run again, three times at most, as a net; the number of tries is a parameter, and every test of a race sets it to one; after that 503, no cookie changed, and the page says that it was not done. A refusal that failed is never shown as done.
4. Works in `open`, `presentation` and `pages`, and with `sites.tracking` off; where the site cannot be seen at all it is the plain 404.
5. The reader's memory of this process forgets the visitor at once; another process within 60 s, in which nothing can be written, because every writer asks `visitorNow`.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts` passes. back-races.test.ts holds real transactions against each other: an outcome being written, a lead being set, a second withdrawal, an answer given anew, a beacon that arrives after it, each before, during and after; in every order the end has no visitor id, no landing and nothing but `denied`, **and PostgreSQL reported no deadlock** (retry off; the error `40P01` fails the case). A yes and a no of two tabs in each order of arrival, the yes sent twice around the no; accept, reply lost, Back, refuse: the visitor is gone though the person has not pressed again yet. A yes, then the signal: taken back once, and a yes by hand after it stays. Killed between commit and answer: the next sending answers "done".
- After a withdrawal a search for the visitor's id in every uuid, text and jsonb column of **every table of schema `tenant`** finds it in `site_consents` alone (the columns come from the catalog, so `command_log` and a table added later are searched too).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- the consent rows keep the id of a visitor who is gone: it names nobody any more and is the proof that the answer was asked for and taken back.

## For the reviewer

You did not see the work and try to break it. Find a moment in which a trace survives. Take back somebody else's consent: another visitor's, another site's, another tenant's. Refuse when the door is closed, the database slow, the site paused, the company shut out: is what the person reads true each time?

## Out of scope

The company's own request (S11, S12), the origins (S20).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S06: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S06 TWS3S07 TWS3S08`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
