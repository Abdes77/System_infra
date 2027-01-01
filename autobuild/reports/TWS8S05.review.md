STATUS: DONE

Changed outside `autobuild/` and `docs/`: yes. `packages/server/src/sites/entries/store.ts`, `packages/server/src/sites/entries/erase.ts`, and the tests `erase.test.ts`, `erase-race.test.ts` and `store.test.ts` in `packages/server/test/sites/entries/`. No path of "Do not change". In `docs/`: one line at the end of `docs/DECISIONS.md`.

Changed frozen file of this step, by full path: `docs/contracts/permissions.md` (6.2), by the builder; this review did not change it.

## Found and repaired

1. **The visit of an erased person came back with the release of a booking (medium).** An entry that was erased while `held` lost its visitor and landing address. The caller still has both from the sending and writes them on the outcome it records just before `releaseEntry`, which then did nothing: the erased visit stood in `site_outcomes` with consent `granted` and the whole address. The step emptied the outcome only when the release came first. The race test checked the visit in that order alone.
   Now `releaseEntry` on an entry that ended with `person_erased` empties visitor and landing address of the given outcome (`clearVisit`, shared with the erasure). The entry is unchanged, the booking stands and is counted, and an outcome that is not there is no error.
   The brief says that `releaseEntry` "does nothing" afterwards. That still holds for the entry; for the outcome I put the brief's first sentence above it, that nothing erased comes back. Recorded in docs/DECISIONS.md.
   Tests: `erase.test.ts`, "held" and "held and suspect", and `erase-race.test.ts`, 200 rounds in both orders. Before the repair: `3 failed | 23 passed`.
2. **A missing word to T12I (small, a comment).** The head of `erase.ts` did not say that one change may erase one record only. A second call in the same change would lock entries after the outcomes of the first, against the order of locks. It says so now. Found by reading, not by a test.

## Independent reading of docs/contracts/permissions.md 6.2, `leadKeys`

**Verdict: accepted, no change needed.**

- **As narrow as it can be.** It takes one id and gives at most two hashes. The type is not a parameter: it is the bound one. An erasure has only the id, and none of the four other functions tells what a record holds. Doing the matching inside records.ts would give this file the table of the entries, which is wider.
- **The code stays inside the clause.** One `getMany` of one id in the caller's transaction, through a store restricted to the bound type; the two values go into `personKeys` and nowhere else. No update, no list, no policy or store handed on. `inside`, now exported, wraps a transaction the caller has already and carries no policy.
- **Another type or tenant.** The id of a record of another type gives `[]`, also when the entry names that type; without a binding it is refused. The read and the hashes use the tenant of the transaction, so a lead of another workspace gives `[]`, and equal people of two workspaces have different hashes. Tested in `site-entry-leads.test.ts`.
- **Can the hashes leave?** I found no way. The one caller is `keysOfRecord` in `erase.ts`; the hashes become a parameter of one query, whose errors pass `withoutWords`, and `eraseEntryPerson` returns nothing. `EntriesMovedError`, audit rows, events and log lines hold none. The export leaves `person_keys` out. The tests look in all tables, an export, the log, the error report and the answers of procedures.
- The hashes have no secret, as `keys.ts` says, and could be guessed from an address or number. They therefore stand only beside the plain values and are emptied with them; the table has a check for it.
- The importers' list is unchanged, and the hash of the file matches the manifest and the `- CONTRACT` line.

## The entry for clean-job.ts in tools/checks/assistant-actions.mjs

Confirmed for the job as built. The file has one `onEvent`, `record.deleted`. `sites.entries.clean` takes no record event and runs by its schedule. Both write only `tenant.site_entries`, an audit row, and `site.entries.forgotten` or `site.entries.cleaned`, which nothing in `packages` or `apps` takes. No record and no outcome is written. `record.deleted` is written in `packages/records/src/store/write.ts` and `links.ts`, for deletions.

## The three deviations

1. **An entry only about to join a deleted lead is left to `sites.entry`: right.** A deletion is not an erasure, and nobody has seen that enquiry. When the person is erased, such an entry is found by the lead's id and emptied, provided the erasure comes before the deletion, as the head of `erase.ts` asks.
2. **A held and suspect booking is ended, not deleted: right.** Deleted, `releaseEntry` would fail and the booking with it. The row keeps nothing of the person, and the cleaning deletes it after 12 months. Problem 1 above was in this case and in the plain held one.
3. **The visit of a released booking's outcome is emptied: right, and it was only half.** The other order is problem 1.

## The reviewer's questions

- **Outbox, audit, queue, command log:** ids, numbers and codes alone. The command log's `digest` is made with a key. No notice exists yet (S04).
- **Deadlock:** job, erasure, withdrawal and deletion on one person are in the 200 rounds, no deadlock. I put a first pass of locks on the lead's own entries back in: red in round 0 with `40P01`; taken out again.
- **Does the cleaning delete an entry whose lead is being made?** No. The id is fixed before the lead is made, and such an entry is not among those that are over. Taken before that, no lead is made.
- **Is an emptied entry tried again?** No: `isWaiting` and the daily walk both ask for answers and the state `received`.
- The remaining points for the track session are told in the final message.

## Run

- The "Done when" tests of the brief, after the repair: `Tests 2398 passed (2398)`.
- `sites/entries`, `isolation/site-entries`, `isolation/site-entry-leads`, `sites/register`, `sites/outcomes`: `Test Files 20 passed (20)`, `Tests 181 passed (181)`.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (5110 cases, 0 failed; tenant tables covered 172 of 172; tenant procedures covered 378 of 378; tenant jobs covered 89 of 89)`.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: `verify: ok` each. Lint was red once for the layout of a line of mine; formatted, then green.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.

Only read: migration 4510, `job.ts`, `match.ts`, `outcomes.ts`, `visitor.ts`, the callers of each new function, and the builder's tests. Not run: the whole `pnpm verify` and the eight shards of the package tests, which ran in the gate before this repair.

No copied file and no new package.
