# Review of TADF2S04i

No changes needed.

## The two questions of the brief

- **A body in which Meta reads another lead id than the door does, or one tenant's lead passes for another's:** none found that this step opens. A long id is given on only after `JSON.stringify` has written the whole body back the same, with the held digits in it, so the digits named are the digits sent. Each held number is known by identity and must stand at `data[].user_data.lead_id`; one that is left over makes the body unreadable.
- **A request that was refused before and passes now, but for the one that is meant:** none found.
  - 600,000 generated bodies at this path, code of `cf6bb3d12` against the new one: 3,672 are read now and were not before. For each, every `lead_id` of the body (read anew with the wire's `parseJson`, which keeps all digits) is among the ids named. No body that was read before is judged differently.
  - The same bodies at `/leads` in place of `/events` get the same answer from both.
  - `isResults` is the only way to the new code: Meta, `POST`, `graph.facebook.com`, `/v27.0/<digits>/events` exactly.

## Checked besides

- Read against each other: `accounts.ts`, `request.ts`, `staysInAccount` in `reach.ts`, the manager's check in `managed.ts`. The other readers of the body are as the report lists them; `grep` for `JSON.parse` below `transport/` shows no further reader of a request's body.
- Five faults planted in `accounts.ts`, one at a time, each found by `meta-lead-id.test.ts` (failed of 101): the ones left over ignored 16, comparison dropped 15, path not looked at 11, id given on as a number 20, second name in other letters let through 5. The file was put back and is byte for byte the committed one.
- Of the seven requests in the wire's `sendResults` fixtures, only `build-lead-id` and `build-lead-id-value` answer differently. I did not repeat the builder's comparison of all 624 requests of five wires.
- The two deviations are right. Holding only numbers named `lead_id` keeps a long `event_time` judged as before, which the brief also asks for; and the map does the work of `JSON.isRawJSON`.
- `REFUSED` in `reach.test.ts` skips nothing: the test asserts `false` for each of the four.
- No frozen contract file changed, no protected file changed, no copied file, no secret, nothing outside "Owns".

## Left open, no change made

- **TADF2-door-2**, low, older than this step and unchanged by it: how the door reads a request body (isolation). Owner: TADF2, for TADF2S18. The details went by message to the chain session, not into this report (board order 685: the repository is public and the point is not repaired yet); this line was shortened by the track's session, nothing else was.
- The `sendWire` cases of the new test use a connected account only, as the report says; the managed one is proved through `checkAccount` and `staysInAccount`, which is what the brief asks.

## Commands

- `tadf2-checks.mjs tests` with the four files: ok, 536 passed. `pnpm test packages/server/test/advertising`: 36 files, 5,603 passed.
- `tadf2-checks.mjs needs TADH TADK`, `untouched`, `types`, `scope TADF2S04i`: ok. `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- Full `pnpm verify`: not run by me, as `TADF2-common.md` section 3 says for a review that changes no code. The builder's log ends `TADF2-EXIT 0` (07:23 UTC).
- `tadf2-checks.mjs verified` and `paper`, run before this file existed, failed with "code changed after the log": the step was committed at 07:27 UTC, after the log, and `verified` reads the time of the commit. By its code it no longer compares the age once this file is there; I did not run it again.
