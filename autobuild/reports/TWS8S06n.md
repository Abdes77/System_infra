STATUS: DONE

Contract file changed: `docs/contracts/permissions.md` (clause 2.18, "Who applies it": three files instead of two; recorded at the end of `docs/DECISIONS.md` and in `tools/contract-frozen.json`). It needs the independent review `autobuild/reports/TWS8S06n.review.md`.

## What was done

1. **Numbers** (`packages/server/src/sites/entries/keys.ts`): a number is found in every writing with its country code a record may hold, in any country. The forms are made from the parsed number and kept only when they are read as the same number. Keys and the form that is written are as before. `samePhone` (`read.ts`) uses the same forms. The one known exception is under "Limits".
2. **Offers** (`packages/server/src/sites/entries/records.ts`): the lead a form makes is narrowed to the kinds of record of the offer, like what the inbox and the calendar write. A lead the offer leaves out waits with the existing code `lead_refused` and is made by `sites.entries.resume` or by a person's "accept" once the offer has the kind. A lead that is there is found and linked as before. The kinds are asked for only when a lead is about to be made, before its change begins, so never inside a transaction.
3. **Browser test** (`e2e/sites.spec.ts`, `e2e/db.ts`).
4. **KWS8** taken over from the second machine (e321c69015), read and measured again; the leads of its plan now have the home zero behind the country code among their writings.

## Done when

**KWS8 exits 0, twice with two seeds.** `KWS_STEP=TWS8S06n node tools/kpi/sites.mjs --only KWS8 --gate --seed <n>`, on the code as it lies here:

| seed | exit | time | lost | twice | doubled | changed | traces | fewest kills at a seam | fewest consents at a moment |
|---|---|---|---|---|---|---|---|---|---|
| 20270101 | 0 | 440 s | 0 | 0 | 0 | 0 | 0 | 48 (`done`) | 51 (`store`) |
| 424242 | 0 | 441 s | 0 | 0 | 0 | 0 | 0 | 50 (`read`, `change`, `row`, `commit`, `done`) | 53 (`store`) |

23 faults were planted and seen before each. Both lines are in `docs/KPI_LOG.md`.

**The judge's tests pass.** `pnpm test packages/server/test/sites apps/site tools/`: 361 files, 7,840 tests passed, exit 0 (`tools/kpi/test/sites-forms.test.ts` among them).

**The browser test passes three times in a row.** `pnpm test:e2e e2e/sites.spec.ts`, each run alone:

| | 1 | 2 | 3 | mean |
|---|---|---|---|---|
| before | 46.2 s | 47.0 s | 47.0 s | 46.7 s |
| after | 46.8 s | 46.9 s | 48.1 s | 47.3 s |

0.5 s more; the limit was 10 s. (A first run after, before the last edit of the clean-up, took 47.0 s.) After the runs `tenant.site_entries` and `tenant.site_outcomes` of the browser database are empty. With the page's scripts blocked the test is red (tried once, taken out again). `node tools/checks/e2e-gate.mjs`: exit 0.

**KWS9 with the form's driver, no gate.** There is no full reading:
- `node tools/kpi/sites.mjs --only KWS9` ended without one ("kws9-load.ts ended with 143"), some 80 minutes after its start, which is the run's own limit (`RUN_MAX_MS`). It was in part (e), the sign-ins under load, and had not come to the parts with the form. For about two minutes I had a run of the checks beside it, which may have slowed it.
- `node tools/kpi/sites.mjs --only KWS9 --parts abcd` (495 s, a trial, nothing recorded) says "missed", because of the endpoint `report` alone; see "For the chain session". The form: 0 done or noted twice, 0 that never got through. (a) 0 of 10,000 stored; (b) 93 of 10,000 stored and not suspect; people refused 0, suspect 1 of 200. The known limit: with the form's `proofAfter: 30`, 20 of the 20 people without script were suspect beside the robots and 15 without any. Nothing here changes for it.

**Other checks.** `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. `node tools/checks/frozen.mjs`: 54 files match. `packages/server/test/procedures/site-entries.test.ts` and `packages/server/test/offers/store-callers.test.ts` pass. The whole verify was not run; it is the track session's.

## Tests that failed before

With the three source files as they were, 8 tests were red and are green now: three in `entries/keys.test.ts`, two in `entries/lead.test.ts` (every way of writing; an offer without this kind), two in `procedures/site-entries.test.ts` (`samePhone`; accepted while the offer leaves the kind out) and one in `offers/store-callers.test.ts`. One expectation in `keys.test.ts` was changed because the list of forms is longer on purpose. KWS8 (seed 5, 60 histories) with the old forms: leads doubled in 6 histories or more; with the new ones 0.

`sites.entries.accept` needed no repair: it only queues the job, so it answers 200 and the entry then waits with its reason. That is now tested.

## The open question: `visitorNow` taken out of the job

The judge is not blind; the rest of the code covers it. Three things do, each tried with seed 5:
- the second reading of the entry under its lock: a consent that was taken back is already on the entry;
- the table's own guard (`tenant_fn.site_entries_guard`): with that reading gone too, a visitor that is no longer the row's is refused, the run fails once and its next try reads anew. 60 histories: 0 traces. History 35 alone shows it: `sites.entry failed 1`, then right;
- `recordSiteOutcome` asks `visitorNow` itself. With this taken out as well KWS8 is red: traces on outcomes in histories 7, 22 and 48.

What the job's own call adds is the order of the locks (visitor before entry), so that a withdrawal and the job do not wait for each other. All mutations are out again.

## Limits

- Codes of a telephone carrier between the home prefix and the number (Brazil, South Korea, Colombia) are not among the searched forms.
- The kinds of an offer are at most 30 seconds old, as for every other user of them.

Used: `libphonenumber-js` (installed) for the forms; `withinOffer`, `restrictStore`, the walk `sites.entries.resume` and the code `lead_refused` as they are; `api`, `apiSignIn` and the document `consultancy`, which has the form already, in the browser test; KWS8 of the second machine. No search for other code was needed and nothing was copied.

Deviations:
- The sending without script goes over Node (`api` of `e2e/helpers.ts`) and not over Playwright's request context, as every request of these tests that no browser makes.
- `removeSite` answers the leads the entries made, and the test removes them through the API.
- KWS9 was read in the parts (a) to (d) only, as said above.

Skipped: none.

Refused: none.

Other tracks' files: `e2e/sites.spec.ts` and `e2e/db.ts` (TWS1), the additions of point 3; `packages/server/src/limits/offer-kinds.ts` (one line of the head comment) and `packages/server/test/offers/store-callers.test.ts` (TOF1; the new entry for the websites' store); `docs/contracts/permissions.md` 2.18.

For the chain session:
- KWS9 (d) misses its target at the endpoint `report`: in the ways press, crash and other none of 500 got through; nothing was done twice. Repeat: `node tools/kpi/sites.mjs --only KWS9 --parts d`. Likely cause, read and not proven: the line of `report` allows 500 an hour for one site, and the measurement sends more than that to each of its sites. Neither the form nor this step touches it (TWS12, TWS18).
- One point for the track session, told in the final message.

## After the first whole verify (track session, 2 January, 06:10 UTC)

The first whole verify on the merged code was red in 5 of 197,846 tests, all of them seams of the merge or older. Repaired by the track session, for the reviewer to judge:

- packages/db/src/person-tables.ts: T12I's list asks for a line for each tenant table; `site_entries` has one now (`module:sites`: `eraseSitePerson` empties it).
- packages/server-admin/test/sites/whole-way.test.ts (TWS12): it lists every job of the websites that runs. Publishing the company's set-up now also runs `sites.entries.resume`; the test takes that run first, by name, and every later list is as strict as before.
- packages/db/test/workspace-names-held.test.ts (keeper-69): its signups need the plan `standard`, which only other files made, so on a fresh database it was red when it ran before them. It makes the plan itself, as billing-signup-once.test.ts does.
