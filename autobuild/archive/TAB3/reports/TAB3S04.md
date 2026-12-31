STATUS: DONE

# TAB3S04: the check at the start and at every new stage

TAB3S07 should look first at the first two points under Deviations: how the tenant's home tells GS12, and the two cases of `gates.test.ts` that went with `passGatesForTests`.

## Done when

1. **Need and stories.**
   - `node autobuild/steps/tab3-checks.mjs needs TAB3S04`: "TAB3S04 has what it needs (TAB7, TAB1S08c, TAB1S09)"
   - `… told platform list,start …/platform-guard.test.ts`: "16 stories passed for platform" (8 of `list`, 8 of `start`)
   - `… told tenant start …/tenant-guard.test.ts`: "6 stories passed for tenant"
2. **`start-gate.test.ts`**, 51 cases, in both homes unless said otherwise:
   - each point alone: a kind that is gone, an act without a limit, the switch, version `a` (old ref; right ref with other content; nothing in use; another order of the members of its content is the same content), each version against a staff limit and a fixed one, `facts` that throw, the two limits of the AI, the codes waived
   - a list saved at once with a start, platform: the save first, and the start waits and is held to the new floor; the start first, with and without a row of the kind, and the save waits and hears `in_test` or `in_use_breaks`. Tenant: the test keeps the revision it was checked against, and the next start reads the list anew
   - 200 rounds of six at once (two starts, two replaces that change the subject, a stop, a save): only `ok`, `changed_since`, `wrong_state` or `subject_busy`, no deadlock, no hang
   - a list saved between amounts and confirmation: a floor a version breaks, one that all pass, a value for one of two codes, a new currency, all values
   - two AI starts at once for the third place, 6 rounds in alternating order: one is refused
   - a draft of staff replaced or started by the AI with 2,001; the confirmation with one code too many, one too few, in another order, by the AI, a kind and the watch; a repeated start; stored values above the default (4,500 and 4); the lowest and highest amount of each version
   - switched off for all, the kind and the tenant, for staff and the AI: `switched_off` with row, events and audit rows as before, while another kind and another tenant start; on again, the same draft starts with the same `rev`; a switch or a list that cannot be read starts nothing; 30 rounds of a switch at once with a start in both orders. `all` is never committed (a rolled back transaction, and the seam in a tenant)
   - eight starts at once of a kind that reads the database
3. **`content-inert.test.ts`** (`… passed 10 …`: "26 tests passed"): 12 plants in content and ref, in each home. The life without a plant is asserted on its own, so the comparison is not between two empty runs.
4. **All suites.** `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 23 files, 620 tests passed. `git grep passGatesForTests -- packages apps tools` finds nothing.
5. **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the full run. The full `pnpm verify` through `tab3-verify.sh`, first run: 1,629 test files and 63,961 tests passed; 26 files and 48 tests skipped, none of them by this step.

Verify: exit 0 in 1369 s

**Planted faults.** 19 faults were put into the code one at a time and taken back (checksums compared), and `start-gate.test.ts` was run on each. 17 failed a test at once: among them no subject lock, no comparison after the lock, the AI with the share lock, no lock of AI starts in a tenant, a list or a switch up to 10 seconds old, content not compared, the AI confirming, open tests not counted. One (a kind that reads on a second connection) made the file hang until I stopped it, which is the fault it stands for. One was not found at first: challengers let off every missing value. The case "waives no value of a currency that nobody was shown" was added and finds it.

Rule 14: nothing generic, nothing searched. Reused: the rules of `@erp/experiment-rules`, `canonicalJson` of `@erp/workflow`, `policyIn`, `policyOf`, `tenantOff`, `platformApiIn`, the test tools of TAB1.

Deviations:
- **GS12 in a tenant.** The gate asks six stories of the tenant, GS12 among them, and GS12 has a limit per currency. `defineTestKind` refuses such a limit for a tenant's kind (`scope`, TAB3S03b). Neither the story nor the refusal was changed: `TenantGuardHome` gives the kind one limit per currency, `floor_each.EUR`, and says `floor_each:EUR` to the story. So the tenant proves that codes without a value are waived, not that a limit per currency works there, which no kind can have. A `notIn: ['tenant']` on GS12 would be the other way; the file is frozen.
- **`gates.test.ts`**: the cases "answer with the gate a test gave, the last one first" and "refuse outside a software test, even what a test opened" are gone, because they tested `passGatesForTests` itself. In their place: the gates answer the same outside a software test and export nothing else. "refuse %s" now expects `unknown_kind` for a kind nobody registered, as the brief says, not `no_guard`.
- **TAB1's store tests.** Every case keeps its title and assertions. Two got a gate that a mock answers although they had none before: "is refused by the index" (its old snapshot could fail on the rows of the list instead) and "of %s leaves one event …" (it asserts `limitsRev: null`, and the real gate answers 0). "asks the gate in its own transaction" asks the transaction it opened itself, because `run` no longer holds one, and also shows that `run.read` sees a row that is not committed.
- Beyond "Owns": `gate-sides.ts` (new, both homes behind one face for the two new test files), two refusals and one accepted kind in `kinds.test.ts`, `readerOn` of the staff side's policy.ts exported to its folder, a comment in row.ts, and the shared part of `platform-guard-home.ts` as the class `StoredGuardHome`.

Settled details:
- `no_guard` asks `checkFacts` itself whether it knows the act (`unknown_act`), so there is no second copy of that condition; packages/experiment-rules was not touched. An unregistered kind and one without a guard get no new shares either; both can be stopped.
- `facts` that throw, or answer nothing, refuse with the code `fact_missing` and `{ version }`. A fact that is merely missing refuses with the code of its limit.
- "AI test" is asked for a stage in the same way: a share the AI raises on a test of staff keeps to `test_share_most`. Such a stage does not change the origin.
- A draft that becomes origin `ai` keeps the `staff_id` of who wrote it down first.
- `waived_rev` is the `rev` of the draft that was confirmed.
- `changed_since` carries amounts when the `rev` is another one or the draft changed its subject or kind while the start waited. It carries none when version `a` is not what is in use: that draft has to be replaced.
- `Confirm` moved from moves.ts to gates.ts; the package still exports it.
- No new transaction for the table. The row "start" is now true of the code: subject, row, in a tenant the lock of AI starts, then the list. The stop still takes the row alone (TAB3S08a, S08b). A stage takes the row, and for the AI the list.

For later steps:
- Exported from `@erp/server/experiments`: `lockSubject(tx, { kind, subject }, tenantId?)` (an object, not two texts), `mustBeAbout(row, seen)`, `gateTestOf`, `withConfirmation`, the types `GateRun` and `SystemOrigin`. `lockStartsOfAi` stays in locks.ts.
- TAB4: a start by the AI can hear `switched_off`; the draft stays and starts later with the same `rev`. It also hears `limits_missing` for a kind that confirms, and can never confirm.
- TAB3S05: a tenant's test may hold an older `limits_rev` than the list when both came at the same moment. A test started without a saved list holds 0, never null.
- TAB3S08a, TAB3S08b: `startPlatformTest` and `startTenantTest` show the order: read, `lockSubject`, row, `mustBeAbout`. Closing is still recorded as `kind`; `stopTenantTest` takes `by: 'watch'`.
- TAB3S10a: `experimentsStart` still sends `codes: []`, so through the procedure a kind that confirms cannot be started yet. The `detail` of `limits_missing` and `changed_since` is `{ codes, rev, amounts: { a: { lowMinor, highMinor, currency }, … } }`, that of a version's limit `{ version }`.
- TAB3S06b, S08b, S09b: `TenantGuardHome` has `place`, `confirm`, `silence` and the record of an apply, but no story of the group `start` uses them, so they have not run yet.
- TAB1S10 to S12, and TAB3S11: `useStandInKinds()` opens nothing any more, the stand-ins pass the real gate. Version `a` has to be `version('first')` of `stories/input.ts`, or what the harness said with `standInUses(subject, version)`. At most 3 tests of the AI per stand-in kind are open at once, with at most 2,000 for the challengers.
- TAB5: a kind needs a limit for `use` and for each of its acts; `confirmsMissing` needs `amounts`; `current` answers the same content the draft's version `a` has.

Skipped: nothing.
