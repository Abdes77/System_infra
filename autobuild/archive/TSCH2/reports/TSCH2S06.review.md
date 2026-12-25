# Review of TSCH2S06: procedures schedule.calendars.list, connect, choose, disconnect

Verify: exit 0 in 1272 s

1509 test files passed (28 skipped), 57808 tests passed (50 skipped). One full run after my last code change, nothing beside it.
It took longer than the 1,000 s of the gate; no test failed. Only this report was written after it.

**Not fully independent.** The brief says not to open the builder's report before the reviewer's own findings are written. My first
command printed it together with the brief, so I had read it before the diff. I then checked its claims against the code and with my
own runs. If the independence matters for this step (sign-in and permissions, `CLAUDE.md`), a second reviewer should read the diff
without it.

## Found and changed

1. **Serious: signing in again switched the calendar off** (the orchestrator's decision "Signing in again", made after the build).
   `connect` with the connection already linked cleared the chosen calendar and its busy time, so leaving the vendor's page was enough
   to have busy times offered and booked.
   - `packages/server/src/schedule/calendars/link.ts`: the upsert now changes the row only for another connection. For the same one
     the row (calendar, zone, cache, `version`) and the holds stay, and no `schedule.calendars.changed` is emitted. This is decided
     inside the transaction, so two calls at once cannot get it wrong.
   - The renewed sign-in is still audited as `schedule.calendars.connect`. `commitChange` refuses a change without an event, so its
     event has that name; no job runs on it.
2. **Small, a consequence of 1: the same connection id with another vendor.** `connections.create` takes the id from the caller, so a
   connection can be removed and made again under its old id for the other vendor. The provider is compared too, so this counts as
   another connection. Without it the row would have kept the old provider for ever.

Tests in `packages/server/test/procedures/schedule-calendars.test.ts` (3 new cases, 23 in the file):

- Both vendors, one case each: connect again without tokens (row, holds and events unchanged, no sync run, the busy slot not offered);
  tokens stored (the next run syncs the same calendar); another account (`http_404` stored and shown by `list`, the old cache stays);
  then `choose` puts it right. They fail without the change of 1.
- A connection made again under the same id for the other vendor replaces the link. It fails when only the id is compared.
- "Another connection" is the builder's test, unchanged and passing.
- `beforeEach` now also deletes the sign-ins earlier cases left open: a tenant may have 20, and the new cases went over that.

Also changed to match: the contract comment of `connect`, the row in `docs/ARCHITECTURE.md`, one `TSCH2S06` line in `docs/DECISIONS.md`.
No frozen contract file changed, in the step or by me. Nothing was copied, so no `THIRD_PARTY.md` row is needed.

## Checked, no change needed

- Feature `schedule.calendars`, scope tenant and grant `customize` on all four; `list` is `read`, the others `change`. `connect` also
  requires `config.edit.workflows` and `connectors.oauth` before `startOAuthFlow`, which is called unchanged.
- Another tenant's connection id and a malformed one give `NOT_FOUND` with nothing written.
- No answer, audit row or event holds a token, verifier or state; only the sign-in URL carries the state, by design.
- Lock order: `choose` takes the settings row, the calendar's row, then the holds, as `writeHold` and the sweep start with the settings
  row. The sync takes the calendar's row, then one hold. `connect` takes the connection, then the calendar's row. I found no cycle.
- `choose` runs the sync at once. The builder's change to `sync.ts` (outside "Owns") is needed and correct.
- No second OAuth start, connection store or token reader.
- Isolation inputs: the swap of `connect` names B's connection. The swap of `choose` names B's calendar, but A may have no link then, so
  it can be refused for that reason; the case with A linked is in `schedule-calendars.test.ts`.

## Left as it is

- After `choose` of the same calendar, the sync reads the busy time before the bookings have their event ids back, so their own events
  count as busy until the next run (up to 300 s). It blocks more, never less.
- If a connection is replaced by another one of the same Google account, and the same calendar is chosen while a run is still making an
  event, the old run may delete the event the new run kept (Google's event id comes from the booking). I read this in the code and did
  not reproduce it; it needs both changes within one call to the vendor.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`: `verify: ok`; `--only check`: `check ok`.
- `node tools/checks/feature-keys.mjs`: `feature-keys ok: 64 feature keys, 334 procedures, 33 blocks`.
- `pnpm test` of the four files of "Done when" with `packages/server/test/schedule`: 21 files, 371 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2533 cases, 0 failed; tenant procedures covered 229 of 229).

New test time: 9.8 s (all of `schedule-calendars.test.ts`).

## RUNBOOK lines (for TSCH2S10)

This replaces the builder's third line ("`connect`, also of the same connection, clears the chosen calendar ..."); the other two stay:

- `connect` of the connection that is already linked only signs it in again: the chosen calendar, its busy time and the bookings' events
  stay, also when the sign-in is not finished. `connect` of another connection replaces the link: choose a calendar again; until then no
  busy time counts and no event is written.
- If another vendor account signs in under the same connection, `list` shows the vendor's refusal (`http_404`) after the next run and
  the old busy time stays. Choose a calendar, also when the right account has signed in again: bookings made meanwhile may have kept an
  error and get their event only after a `choose`. The event of a booking cancelled meanwhile may stay in the first account's calendar.
