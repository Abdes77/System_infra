# Review of TIMPVWS02 · Projects and what is there

Two faults and one gap in a test found; all three are repaired.

## Problems

1. **Medium, correctness (the account rule).** `choose` compared the connection under a lock taken in the same statement that joins the time of the last sign-in. When that
   statement had to wait for a sign-in just being saved, PostgreSQL read the connection again but not the joined row, and a sign-in does not raise the connection's version.
   So the choice was saved with the account of the sign-in before, and the first account of a project is the one it keeps. Now the lock is a statement of its own
   (`heldConnection`) and the comparison reads after it. Test: `choose: a sign-in that ends while the save waits for the connection refuses it` (old code: `answered`; now
   `CONFLICT connection_busy`, nothing saved).
2. **Low, correctness.** `choose` without `params` wrote back the parameters it had read before the vendor was asked, over those another choice had saved meanwhile. They are now
   taken from the locked row and checked again. Test: `choose: without parameters it keeps those another choice saved meanwhile` (failed on the old code).
3. **Low, test.** With the check of the source's own key taken out of `listSources`, no test failed: where source and connector share one key, the connector's check hid it. The test
   `list: a key that is off takes its source or its connector away` now also asks with the key of Airtable's token connector on and the source's off.

## Files changed

- `packages/server/src/intake/connected/projects.ts`
- `packages/server/test/intake/connected/sources.test.ts`

No frozen contract file and no file under "Do not change" was changed, by the step or by this review.

## Checks taken out one at a time

41 changes, each run against `sources.test.ts`, `isolation/intake.test.ts` or both, then put back: the keys in `list`; every refusal of `create`, `objects` and `choose`; the
conditions of the limit; each check under the lock; the account rule in three forms; the refusal at `collect.start` in three forms; the swept and the damaged run; the preview of each
of the three; the grant in the contract. 40 were caught at once, the last (problem 3) since its test was added. The two repairs were taken out too: both new tests fail.

## Read and found right

- **Learning of what is not the caller's:** the owner is part of the first query, so a colleague, an administrator and another workspace get the answer of an unknown id. A person without the
  right gets `FORBIDDEN` for own and unknown ids alike; at `collect.start` `NOT_FOUND` comes first. `create` has one answer for every connection that cannot be used.
  `connection_busy` and `rate_limited` do tell a person who may use connections that somebody reads or asked that connection, never who or which project: the brief wants both.
- **Answers:** `get` holds no cursor, mark, host, pin or account id; refusals are constants; the audit entry holds ids, a number and the source's key.
- No transaction is open while the vendor is asked. Locks go project first, then connection, and no writer of a connection locks a project.
- The slot of the hour is taken in one turn, so calls sent at once cannot all pass.
- `importErrors` has a text for each of the 14 codes, without a vendor's name.
- The changes to `every-procedure.ts` and the isolation inputs loosen nothing: a procedure without a grant is held to `NOT_FOUND` as before, and none of the five entries has a `valid`.
- `THIRD_PARTY.md`: nothing was copied, so no row is owed.

## Left as it is

- `create` answers `connection_unusable` also when our own database fails while the connection is read, since `openSource` turns that into a code. Harmless: trying again helps.

## Commands

- The `tests` command of the plan with all its named texts: `390 tests passed`, `timpvw-gate tests ok`, exit 0.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`, exit 0.
- `node autobuild/steps/timpvw-gate.mjs static`: typecheck, lint and check each exit 0.
- `pnpm verify` was not run, as the brief says: the track session runs it for the whole group.
