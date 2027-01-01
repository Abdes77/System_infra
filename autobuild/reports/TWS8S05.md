STATUS: BLOCKED

Everything of the step is built, and every test of "Done when" passes. What is missing is one entry in a file this step may not change: `node tools/verify.mjs --only check`, which the gate runs, is red without it.

**What is wrong, and the change that is needed.** The brief asks for `registerRecordReaction('sites.entries.forget', async () => false)`. The check `assistant-actions` and docs/HOWTO.md ("Tell the assistant that something reacts to a save", point 3) ask that a file with such an answer stands in `NEVER_REACTS` of `tools/checks/assistant-actions.mjs`. `tools/checks` is under "Do not change", so I did not touch it, and I did not word the reaction so that the check no longer sees it. The entry goes below the one for `packages/server/src/sites/jobs.ts`:

```js
  // Empties a deleted record out of what strangers sent to the websites (TWS8); as above.
  'packages/server/src/sites/entries/clean-job.ts': ['record.deleted'],
```

Tried on a copy of the check outside `tools/`, since removed: `assistant-actions ok: 364 procedures have a row, 16 files say whether they react to a save`. It is the only failure of `pnpm check`. The HOWTO asks for an independent review of that entry; the review of this step can be it.

**A second point of the same gate.** `plan.json` protects `docs/contracts` for this step (for S03 it did not), and the track session allowed the change of a clause there. The gate will put `docs/contracts/permissions.md` back unless that path is taken out of `protect`; then `tools/contract-frozen.json` and the `- CONTRACT` line no longer match it.

Changed frozen file, by full path: `docs/contracts/permissions.md` (6.1), with its hash in `tools/contract-frozen.json`. `packages/server/src/sites/entries/records.ts` gives a fifth function, `leadKeys`: the hashes of the e-mail and phone of one lead of the bound type, read in the caller's transaction, never the values. None of the other four tells what a record of a given id holds. The independent reading is the review of this step; the `- CONTRACT` line names `autobuild/reports/TWS8S05.review.md`.

## Done when

1. **An erasure before, between the parts of and after `sites.entry`; 200 rounds.** `erase.test.ts` has each seam, for a lead the entry was joined to and for one it makes. `erase-race.test.ts`, 4 cases of 200 rounds: the job with an erasure, a withdrawal and (every fifth round) a deletion on one person; a withdrawal; the deletion with its job; `releaseEntry`. 42 s together, no deadlock. In the first case, rounds in which the lead is deleted are not held to "no trace" but only to "denied, no landing address": a lead that is deleted before it is erased no longer says whose the other entries are.
2. **The keys of the record** (`erase.test.ts`, "whose entries an erasure finds"): a lead typed by staff; the suspect form is deleted, the unbound, refused and held entries are empty. After the record was emptied first they stay, as the case says.
3. **An emptied entry is at rest**: erased while `received`, `held` and after a, b, c and during d; then its job and `sites.entries.resume` are queued again: no change of the row, no audit row, no outcome. `releaseEntry` changes nothing and the booking stands.
4. **Ten entries, two connections, 200 rounds.** With two passes of locks, the lead's first, red: `1 failed`, `round 0`, `"code": "40P01"`. Taken out again. My first version of this case stayed green with that mutation, because the two hardly met; now both stand at the first entry before either has it.
5. **What an erasure leaves** (`erase-leaves.test.ts`): nine marked words, looked for in every table of the schemas `tenant` and `platform` and in every file of a real export. Message, answers, label and landing address: nowhere. Name, e-mail and phone: `audit_log`, `record_versions`, `records`, `search_index`, and the same four in the export. The line is in docs/DECISIONS.md.
6. **30 days and 12 months to the second**, also from and to a 29 February; 1,000 entries, a child process killed with SIGKILL with its slice deleted and not committed, then the queue's runner to the end (`clean.test.ts`). `tenant job sites.entries.forget` and `tenant job sites.entries.clean` are in `jobs.test.ts`.
7. **After a restore** (`restore.test.ts`, a real restore from a capture): every entry is as before it; a lead newer than the point is gone and its entry stays `done` with that id.
8. The commands:
   - `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/site-entries.test.ts packages/server/test/jobs packages/server/test/assistant`: `Test Files 87 passed (87)`, `Tests 2395 passed (2395)`. `restore.test.ts` was moved into that folder about then, so `pnpm test packages/server/test/sites/entries` ran again after it: `15 passed (15)`, `149 passed (149)`.
   - `pnpm kpi:k1 --gate`: `K1: 0 leaks (5109 cases, 0 failed; tenant tables covered 172 of 172; tenant procedures covered 378 of 378; tenant jobs covered 89 of 89)`.
   - `node tools/verify.mjs --only typecheck` and `--only lint`: ok. `--only check`: FAILED, as above. `node tools/checks/frozen.mjs`: ok.
   - The test files that name something I changed, with `isolation` and `export`: `Test Files 331 passed | 2 skipped (333)`, `Tests 15390 passed | 4 skipped (15394)`.
   - Not run: the eight shards of the package tests and the whole `pnpm verify`.

**The order of S03 is kept and tested with the real job.** `taken.test.ts` now runs `eraseSitePerson` in place of a hand-written erasure, and the record is emptied after it. With the record first: `2 failed`; put back.

**Found by the tests in my own draft.** The cleaning deleted more than 200 in a run: a limit inside the `delete` was read more than once. It now locks the ids first. And `ctx.commit` ends the event, so a run that was queued never went on after its first slice; it uses `commitChange`.

Used: `onSitePersonErased`, `registerRecordReaction`, the jobs `sites.forget` and `sites.clean` as models, `endWithoutLead`, `personKeys`, `entryRecords`, `readEntryBinding`, `publishedSchemaIn`, `changeSiteOutcome`, `commitChange`, `defineJob`, `onEvent`, `defineSchedule`; in tests the restore kit and the export runner of server-admin. No new package, no copied file, nothing searched on npm: glue of the platform.

Deviations:
- `sites.entries.forget` leaves an entry alone that was only about to join the deleted lead; the brief says it empties the lead's entries. It is an enquiry nobody has seen, and its job looks for another lead, as S03 decided. The entry that made the lead, and those that are done, are emptied.
- A held and suspect booking is ended, not deleted: deleted, `releaseEntry` would fail, and with it the booking.
- The erasure also empties the visit of the outcome of a booking that was released and still waits for its lead: that outcome names no lead, so the outcomes' own line misses it.
- Changed outside "Owns": `entries/store.ts` (`endWithoutLead` takes several entries; `uuid` and `EMPTIED` are exported), `entries/records.ts`, `packages/server/src/assistant/index.ts` (one import, asked for by the HOWTO), `packages/server/src/automations/exceptions.json` (the new schedule), `site-entry-leads.test.ts`, `taken.test.ts`.
- The log line of held entries gives how many there are and the id of the oldest: "by its number" can mean either.

Skipped: none. The step has no live check.

Refused: none.

Other tracks' files: `packages/server/src/sites/register.ts` (TWS1): `onSitePersonErased('entries', eraseEntryPerson);` and its import. `packages/server/test/sites/register.test.ts` (TWS1): the key `erase:entries`. None of TWS7 or TWS18.

For the chain session:
- **T12I**: hold the record for update and call `eraseSitePerson` before the record is emptied or deleted. Repeat the whole change on the code `entries_moved`. Call it once more after the commit: what the person sent while the change was open may be joined to the record by then. It stands at the head of `packages/server/src/sites/entries/erase.ts`.
- **T12I**: when an erasure meets an entry whose own new lead was made a moment ago and is another record than the erased one, the entry ends and that new lead stays, with the person's name and address. It is a second record of the person, to be found by T12I.
- An entry whose lead a restore took back keeps its answers, and the cleaning does not remove it, for it still names a lead. S04 shows it without one; whether it should also go after 12 months is open.
- `sites.clean` (TWS1) has the fault described above: when it is queued as an event and not by its schedule, it ends after the first slice of 200. The schedule is not affected, and the next day goes on. To repeat it: write the event `job.sites.clean` for a workspace with more than 200 old versions and call `runJobsUntilIdle` for some seconds. Read in `packages/jobs/src/run.ts` and seen with this step's job; not tried with TWS1's.
