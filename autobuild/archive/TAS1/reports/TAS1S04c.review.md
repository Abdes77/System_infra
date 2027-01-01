One problem found and repaired; two small points left as they are.

## Repaired

1. **A request to the model before the count (medium).** `packages/server/src/assistant/turns/{store,work}.ts`.
   A new turn that found no room (three others of its user at work) was stored without a lease and only then counted. A `continue`
   sent beside its `send` could take it in that moment and ask the model. The builder ended the turn afterwards, which left one
   uncounted request each time, and a whole answer when the model was faster than the count. It needed no luck: `send`s
   that are refused hold the three places while they are counted, so a user over the limit could make the case at will.
   - Now `startTurn` holds every new turn with a lease while it is counted, also without room (`counting` and `waits` of
     `insertTurn`), and gives it back with the existing `giveBackUnused` when it has to wait. A `continue` finds it `held`.
   - The builder's loop in `startTurn` stays for a count that outlasts the lease (40 s). Its test now makes the lease end first.
   - Tests: `turn-limits.test.ts`, "a `continue` while a turn without room is counted asks no model" (count refused and count
     given; both fail with the lease switched off), and `turn-store.test.ts`, "is given without room to a turn that is being
     counted ...". One line in `docs/DECISIONS.md` corrects the builder's.
   - Cost: a turn that waits writes one more change (`assistant.turn_release`), and takes a place of its user while it is counted.

## Left as it is

- When the end of a refused turn finds the database busy three times, the turn stays `working` and a `continue` after its lease runs
  it uncounted. The builder named it; it is the same case as a call killed in between, which the brief allows.
- The builder's lines in `docs/DECISIONS.md` stand under the heading of track T15D, not of TAS1. Mine stands beside them; none was moved.

## Checked

- Never counted twice: the same id one after the other and at once, another user's id, a stored answer whose row is gone, `continue`,
  `turn`, `cancel`, and every refusal before the insert.
- The order user, then workspace; a limit of 0; a store that is down for either counter; the refusal again for the same id; both
  modes of the limits; keys that name tenant and user; no text of an error in the report of it.
- `ai_turns_unmetered` beside each estimate and none for a request the provider refused; the estimate is unchanged.
- `limits-zero.test.ts` and `beyond.test.ts`: both changes are right, neither is a weakening. No second implementation, nothing
  copied, no secret, no stub.

## Runs

- After the last edit: `npx vitest run` on the assistant's `turn*` tests, `packages/server/test/limits`, `fair-use.test.ts` and
  `limits-zero.test.ts`: 27 files, 653 tests passed. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run, as the brief says: the full `pnpm verify`. The builder's log `.tmp/tas1/verify-TAS1S04c.log` is not on this machine, so its
  `exit 0` was not seen here; it is also older than the merge of main 6e466b920 and than this repair.

Frozen or protected files changed: none.
