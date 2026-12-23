STATUS: DONE

# TAB3S03c: writing modes and the staff's list (`policyIn`, `setMode`, `saveLimits`, `listKinds`, `limitHistory`)

One change goes beyond "Owns" and changes behaviour of TAB3S03b: see the first point under Deviations. TAB3S07 should look at it.

## Done when

1. **Need and stories.** `node autobuild/steps/tab3-checks.mjs needs TAB3S03c`: "TAB3S03c has what it needs (TAB7, TAB1S08c)". `node autobuild/steps/tab3-checks.mjs told platform list packages/server-admin/test/experiments/platform-guard.test.ts`: "8 stories passed for platform".
2. **`policy.test.ts`** (`tab3-checks.mjs passed 15 …`: "24 tests passed"), in a database of its own:
   - two saves at once with and without a row: "two saves of the same revision, …"
   - `rev` 0, a lock makes the row, then a save and a mode with `expectedRev` 0: "staff read rev 0, then a lock makes the row: …"
   - a save, a mode of the kind and a mode of the family each wait for an open transaction with `policyIn(…, 'share')`; two readers do not wait for each other
   - refusals leave row, revision and history, also when the transaction that caught the refusal is committed: "leaves row, revision and history as they are, …"
   - `null` for a value that is not stored, also while a test is open
   - a floor above the old version while the winner is watched, and 20 rounds at once with the undo of that winner in both orders: always `in_use_breaks`. The undo is a stand-in transaction of the test (the real one is a later step); half of the rounds take no lock on the list
   - a kind of scope `tenant`: nothing of the kind is asked, `checked_later`, `in_test` from the index
   - the AI, a kind and the watch: `staff_only`
   - two families and a followed kind in opposite orders, 40 rounds; a kind and the one it follows, both without a row, 40 rounds: no deadlock
   - the first mode of a family at once with `policyIn` of a kind without a row, 100 rounds, both orders: seen, or it waits
   - eight saves at once of kinds whose `current`, `facts` and `currencies` read the platform: all end
   - Faults planted one at a time in policy.ts and taken back, each of which failed tests: keys not sorted (deadlock), the kind's own row made first (deadlock), no lock, a second connection instead of `platformApiIn` (the saves hang), version `a` not checked, the family's row not locked for a reader.
3. **`only-writer.test.ts`** ("21 tests passed"): only policy.ts writes the two tables; 15 planted forms are seen; as `erp_client` insert, update, delete, truncate and merge on each of the four tables answer 42501.
4. **Commands.**
   - `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 20 files, 516 tests passed
   - `pnpm test packages/db`: one run had one failure, the list of exports in `write-path/exports.test.ts`, and one unhandled rejection in the new `platform-api-in.test.ts`. Both were repaired and the two files pass; the whole folder ran again inside the full verify
   - `pnpm check:imports`: "imports ok: 3915 files, 18819 imports"
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
   - the full `pnpm verify` through `tab3-verify.sh`: `VERIFY-END exit 0 in 1525 s`, 1,626 test files and 63,857 tests passed; 26 files and 48 tests skipped, none of them by this step

Verify: exit 0 in 1525 s

Rule 14: nothing generic, nothing searched. Reused: the rules of `@erp/experiment-rules`, `policyFrom` and `modeKeyOf`, `reasonOf` of the staff procedures, the scratch database of `test/staff-roles/scratch.ts`, `storedPlatformTest`.

Deviations:
- **`modeKeyOf` changed, not only exported.** The brief says it is null for an unknown end, and TAB3S03b made such a follower `staff_first`. The frozen story GS03 (its last line) wants the opposite: a kind that follows one that is not registered uses the mode stored for that one, as Q43.302 says ("need not be registered yet"). The two cannot both hold, so I followed the story and the specification. `modeKeyOf` now answers `{ key, family: null }` for an unknown end and null only for a circle; `policyFrom` then takes the stored mode of that key, else `staff_first`, and never a family or a default. The case in `packages/server/test/experiments/policy.test.ts` that asserted the old behaviour was rewritten, because it contradicted the story. Effect: the AI may apply in one more case, only where staff stored "the AI applies" for the followed key itself and the follower's own list is complete.
- What follows from it: the mode of a family cannot reach the row of a followed kind that this process does not know. So that staff can always take such a mode back, `setMode` also takes the key of a followed kind that is not registered.
- `experiment-policy-functions.test.ts` takes the six family rows one by one in the order of their keys and makes the missing ones, instead of one `select … order by kind for update` over those that exist. Else a family row that another test file makes meanwhile would appear in its answers on a fresh database. No case is lost.
- Changed outside "Owns": `reasonOf` moved from `procedures/experiments.ts` to `src/experiments/reason.ts`, so that there is no second copy; `platformApiIn` in the list of `packages/db/test/write-path/exports.test.ts`; the three new codes in the comment of `errors.ts`.
- `recheck` of `platform-guard-home.ts` throws and names TAB3S05: nothing on the platform checks open tests again yet, and no story of the group `list` asks it.

Settled details:
- `saveLimits` locks only the row of its kind; `policyIn` locks the kind, the end of the chain of `follows` and that one's family; `setMode` of a family locks the family and the stored rows of its kinds. All in the order of the keys (code units). No new row for the table of transactions: save and mode take point 4 only.
- Tests are read before what is in use, so that a return at the same moment is seen in one of the two even if it takes no lock on the list.
- Only the named values are checked by `valueFaults`; what stays is not, so a code the kind no longer has does not block a save. Also `invalid`: `characters` (a text the database cannot store) and `size` (a list over 16,384 bytes).
- Two readers do wait for each other while the first of them makes a row nobody had made: the insert is a lock.
- `setMode` raises `rev` of a kind only when it takes a mode away from it.
- The writers write no staff audit row; the procedure that calls them does, as with the moves of the platform store.
- An act of a kind that no limit names is refused by `checkFacts` (`unknown_act`), so a list of such a kind can only be saved while nothing is in use.

For later steps:
- `ExperimentError` of `saveLimits`: `in_use_breaks` has `detail: { subject, ref, code }[]`, each version once with its first code; `in_test` has `issues` with the codes; other origins are `staff_only`.
- TAB3S10a: a `KindPolicyRow` has `mode` (in force), `own`, `follows` and `byFamily`, each of the last three with `stored` and `rev`. `rev` is what `setMode` compares for that target; `own.rev` is also the one for `saveLimits`. The procedures call `context.audit.record(tx, …)` in the same transaction. `limitHistory` takes `before` as a `limitsRev`.
- TAB3S04 and TAB5: a save asks `facts(read, version, act, null)`; a kind has to answer for the input `null`, or no list can be saved while the version is in use.
- `platformApiIn(tx)`: a function that moves a hostname counts the change before the commit, so its caller calls `noteHostChange` once more after it. `experiment_unit_note` stays one call per transaction.
- Later groups of the platform's stories: `PlatformGuardHome` keeps what is in use in memory, so a transaction that is rolled back does not take it back. The group `apply`, which kills transactions, has to move it into rows.
- TAB3S05 connects `recheck` there.

Skipped: nothing.
