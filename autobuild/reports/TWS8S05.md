STATUS: DONE

Second round. The work of the first build was put back by the track session. Its source under `packages/server/src` was read again against the brief and is unchanged. This round added the tests the chain session asked for, one line in docs/DECISIONS.md, and one correction there (the clause of the contract is §6.2, where the text stands, not §6.1). Every command below was run in this round unless it says "first round".

Changed frozen file, by full path: `docs/contracts/permissions.md` (6.2), with its hash in `tools/contract-frozen.json` and the `- CONTRACT` line, which names `autobuild/reports/TWS8S05.review.md` as the independent reading. The text and its hash are those of the first round.

## Done when

1. **An erasure before, between the parts of and after `sites.entry`; 200 rounds.** `erase.test.ts` has each seam, for a lead the entry was joined to and for one it makes. `erase-race.test.ts`, 4 cases of 200 rounds: the job with an erasure, a withdrawal and (every fifth round) a deletion on one person; a withdrawal; the deletion with its job; `releaseEntry`. No deadlock. In the first case, rounds in which the lead is deleted are not held to "no trace" but only to "denied, no landing address": a lead that is deleted before it is erased no longer says whose the other entries are.
2. **The keys of the record** (`erase.test.ts`, "whose entries an erasure finds"): a lead typed by staff; the suspect form is deleted, the unbound, refused and held entries are empty. After the record was emptied first they stay, as the case says.
3. **An emptied entry is at rest**: erased while `received`, `held`, after a, b, c and during d; then its job and `sites.entries.resume` are queued again: no change of the row, no audit row, no outcome. `releaseEntry` changes nothing and the booking stands.
4. **Ten entries, two connections, 200 rounds.** Green. With two passes of locks, the lead's first, it was red in the first round: `1 failed`, `round 0`, `"code": "40P01"`; not repeated in this one.
5. **What an erasure leaves** (`erase-leaves.test.ts`): nine marked words, and new in this round the two hashes, looked for in every table of the schemas `tenant` and `platform` and in every file of a real export. Message, answers, label and landing address: nowhere. Name, e-mail and phone: `audit_log`, `record_versions`, `records`, `search_index`, and the same four in the export. The hashes: in `site_entries` alone before the erasure, nowhere after it.
6. **30 days and 12 months to the second**, also from and to a 29 February; 1,000 entries, a child process killed with SIGKILL with its slice deleted and not committed, then the queue's runner to the end (`clean.test.ts`). `tenant job sites.entries.forget` and `tenant job sites.entries.clean` are in `jobs.test.ts`.
7. **After a restore** (`restore.test.ts`, a real restore from a capture): every entry is as before it; a lead newer than the point is gone and its entry stays `done` with that id.
8. **The further tests for `leadKeys`** (new in this round):
   - Nothing for a record of another type, a lead of another workspace, a deleted lead and an id that is not there; an erasure by any of them leaves the waiting entry of the same person alone; one id in two workspaces gives each its own person (`packages/server/test/isolation/site-entry-leads.test.ts`, "the keys of a lead").
   - No hash in a log line or an answer, before and after an erasure: `records.get`, `history`, `list` and `search` (also for the hash itself), `audit.list`, `sites.list`, and every procedure of the contract that reads, called without an input: 148, of which 70 answered 200 and the others refused; both kinds are searched (`packages/server/test/sites/entries/erase-keys.test.ts`).
   - An erasure that fails in the database with an error that quotes the hash: the answer of the procedure, the error, the report to the error service and the log hold none. The test first shows that the database did quote it. The procedure is a stand-in, for the real one is T12I's.
   - No hash in an audit row or event: point 5, which reads `audit_log` and `outbox` with all other tables.
   - Both were seen red: with the driver's error let through, `1 failed`; with the hashes written to the log, `2 failed`. Taken out again.
   - They turned up nothing in the code.
9. The commands:
   - `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/site-entries.test.ts packages/server/test/jobs packages/server/test/assistant`: `Test Files 89 passed (89)`, `Tests 2398 passed (2398)`.
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (5110 cases, 0 failed; tenant tables covered 172 of 172; tenant procedures covered 378 of 378; tenant jobs covered 89 of 89)`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. The check entry of b4f3424fcb is what was missing in the first round.
   - `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
   - The tests of the contract's importers, of the frozen files and of the registered automations, `site-entry-leads`, `sites/entries`, `export` and `automations`: `Test Files 31 passed (31)`, `Tests 481 passed (481)`.
   - First round, on the same source: the test files that name something changed, with `isolation` and `export`: `331 passed | 2 skipped (333)`, `15390 passed | 4 skipped (15394)`. I started a list of 238 such files again in this round; it did not end within ten minutes and was stopped without a result, so it proves nothing.
   - Not run: the eight shards of the package tests and the whole `pnpm verify`; the shards are in the gate.

**The order of S03 is kept and tested with the real job.** `taken.test.ts` runs `eraseSitePerson` in place of a hand-written erasure, and the record is emptied after it. With the record first: `2 failed` (first round); put back.

Used: `onSitePersonErased`, `registerRecordReaction`, the jobs `sites.forget` and `sites.clean` as models, `endWithoutLead`, `personKeys`, `entryRecords`, `readEntryBinding`, `publishedSchemaIn`, `changeSiteOutcome`, `commitChange`, `defineJob`, `onEvent`, `defineSchedule`; in tests the restore kit and the export runner of server-admin, `crmWorkspace` and `testApp`. No new package, no copied file, nothing searched on npm: glue of the platform.

Deviations:
- `sites.entries.forget` leaves an entry alone that was only about to join the deleted lead (accepted by the chain session).
- A held and suspect booking is ended, not deleted: deleted, `releaseEntry` would fail, and with it the booking (accepted).
- The erasure also empties the visit of the outcome of a booking that was released and still waits for its lead (accepted).
- Changed outside "Owns": `entries/store.ts` (`endWithoutLead` takes several entries; `uuid` and `EMPTIED` are exported), `entries/records.ts` (`leadKeys`; `inside` is exported), `packages/server/src/assistant/index.ts` (one import, asked for by the HOWTO), `packages/server/src/automations/exceptions.json` (the new schedule), `site-entry-leads.test.ts`, `taken.test.ts`, `docs/contracts/permissions.md`, `tools/contract-frozen.json`.
- The log line of held entries gives how many there are and the id of the oldest: "by its number" can mean either.
- `autobuild/kpi.json` holds the new figures of K1: `pnpm kpi:k1` wrote them, not I.

Skipped: none. The step has no live check.

Refused: none.

Other tracks' files: `packages/server/src/sites/register.ts` (TWS1): `onSitePersonErased('entries', eraseEntryPerson);` and its import. `packages/server/test/sites/register.test.ts` (TWS1): the key `erase:entries`. None of TWS7 or TWS18.

For the chain session:
- **T12I**: hold the record for update and call `eraseSitePerson` before the record is emptied or deleted. Repeat the whole change on the code `entries_moved`. Call it once more after the commit: what the person sent while the change was open may be joined to the record by then. It stands at the head of `packages/server/src/sites/entries/erase.ts`.
- **T12I**: when an erasure meets an entry whose own new lead was made a moment ago and is another record than the erased one, the entry ends and that new lead stays, with the person's name and address. It is a second record of the person, to be found by T12I.
- **The gate**: if `plan.json` still protects `docs/contracts` for this step, it puts `docs/contracts/permissions.md` back, and `tools/contract-frozen.json` and the `- CONTRACT` line no longer match it. I did not look whether that was changed since the first round.
- An entry whose lead a restore took back keeps its answers, and the cleaning does not remove it, for it still names a lead. S04 shows it without one; whether it should also go after 12 months is open.
- `sites.clean` (TWS1): when it is queued as an event and not by its schedule, it ends after the first slice of 200, for `ctx.commit` ends the event. The schedule is not affected, and the next day goes on. To repeat it: write the event `job.sites.clean` for a workspace with more than 200 old versions and call `runJobsUntilIdle` for some seconds. Read in `packages/jobs/src/run.ts` and seen with this step's job in its first draft; not tried with TWS1's.
