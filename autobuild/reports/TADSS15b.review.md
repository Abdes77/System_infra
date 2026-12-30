# Review of TADSS15b: writing changes into the journal, and the stop

Review model: Opus. The step is planned on Fable; this session's reviewer ran on Opus, so the second look is owed.
Fable owed: packages/server/src/advertising/changes/write.ts, propose.ts, stop.ts (line added to autobuild/FABLE_OWED.md)

One problem found and fixed (medium, money).

Changed: packages/server/src/advertising/changes/stop.ts, packages/server/test/advertising/changes/stop-in.test.ts,
tools/test/count-baseline.json, one line each in docs/DECISIONS.md and autobuild/FABLE_OWED.md. No frozen contract file changed.
Nothing was copied, so THIRD_PARTY.md needs no row.

## Problem

1. **Medium: a stop passed by a campaign whose start had already left.** `stopIn` paused only campaigns that read as active here. A
   start in `sending` or `unknown`, or half done, cannot be cancelled, and until its answer is recorded the campaign still reads
   `paused`. So the stop wrote no pause for it and did not name it in `pauses`; with a lost answer it could run until the read-back.
   `runnerBasis` already counted such a start as "may be active". `stopIn` now does too, by the campaign's id or by plan and
   `planKey`, within the account. New test: "pauses a campaign whose start has left, though it still reads as paused"; it fails
   on the old code. The answer must still be looked at afterwards (TADSS16, 17b, 19c): a start can land after the pause.

## Looked at and found right (by reading, unless a test is named)

- **Ids and keys:** accounts, objects, plans and undone changes are read with the tenant's id; the object must be of the account, the
  platform the account's; the key is computed again last. Everything is checked before the first write.
- **Written twice:** the settings lock is taken before the journal is read, and the unique key stands behind it. Another cause for
  the same create finds it by its marker. The runner's relative or repeated work is numbered and bounded.
- **Brought back:** an applied row never. An ended one by staff, a newer plan version, or `safety` for its own; approvals go.
- **The builder's choices:** a renewed create loses its approval and its content is the newer one only while nothing of it was done:
  right. `runner` from outside only pauses our ad, `staff` needs a `staffId`, `safety` and `removed` are refused: right. The tenant's
  stop below `changed_outside`: right, else a tenant could end a stop that is staff's.
- **Locks, audit, alarms:** settings, accounts, changes, in that order; `proposeChanges` writes audit row and event in the same
  transaction, `stopIn` leaves both to its caller's `commitChange`; no alarm is raised here.

## Left as it is, for later steps

- **TADSS15c:** a pause that is open is answered and not written again (the brief). A start written after that pause is newer than
  it, so "older than the last safety pause" does not refuse it. The claim must also hold a start while a pause of its campaign is open.
- **TADSS15c:** a start that staff set back keeps its old `created_at`; by that time alone it would be refused as `overtaken`. It fails closed.
- **TADP, TADX (low):** the marker of a `create_ad` is not checked, because the hash of its content is not exported by `@erp/ads`. A
  wrong marker makes an ad twice or not at all; it cannot leave the account, and an ad has no budget of its own.
- **Low:** an `undo` must name a change of the same account, not of the same object; a change by one plan may name an object of
  another plan of the same tenant. The guard judges both.

## Commands run

- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0. After it only the count baseline and `FABLE_OWED.md` changed;
  `tools/test/count.test.ts` passed on them (18).
- `vitest run packages/server/test/advertising`, all projects: 109 files, 6,142 tests passed.
- `tads-checks.mjs scope` and `attacks --step TADSS15b`: ok.
- The full `pnpm verify` was not run (contract section 1). The code changed after 0818a912d9, so the step needs another full run.
- Afterwards: GitHub's full run of 9a52dc8b68, which holds the repair, is green; nothing outside `autobuild/` changed since. The verdict stands.
