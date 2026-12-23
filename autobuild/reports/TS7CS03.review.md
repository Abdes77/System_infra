# TS7CS03 · Review

One problem found and repaired.

## Problems

1. **Medium, repaired: reading the registry could hang on a lost region** (`tools/standby/registry.mjs`, `loadRegistryConfig`).
   Each read inside the transaction had its 5 seconds, but its `begin` and its `commit` had none. A platform database that went silent right after it had said which side it is, or right after the last read, left the command waiting without a limit. The brief says that no command hangs on a lost region.
   Shown first with a proxy that stops passing data on: the load had not ended when the test ran out after 60 s.
   Now the `begin` has the same 5 seconds and is refused with `reading the registry did not finish within 5 s`. The result no longer waits for the end of the read-only transaction; closing the connection stays limited to 1 second. The snapshot and what is read are unchanged.
   Test: `tools/standby/test/registry.slow.test.ts`, "a side that goes silent at the start or the end of the reading is no hang" (both cases; red before the repair, green after).

## Changed frozen file of the step

- `docs/contracts/tenancy.md` (§1.7, one sentence appended), with `tools/contract-frozen.json` and the CONTRACT line in `docs/DECISIONS.md`. Judged right: the sentence is the one of the brief, migration 3105 takes exactly these privileges away, and `standby-seal.test.ts` shows `42501` for `erp_admin` and `erp_client`. This review did not change the file.

## Checked, nothing to change

- Sealing: one shared check for both additional data; a value copied to the other table, another id or another role does not open. The reseal is one transaction. No message carries a URL, password, key or sealed value.
- The side table: every row of the brief, and the open cases written in `docs/DECISIONS.md`. The tie of two primaries goes to the environment's primary, as in `cleanupDecision`.
- The pair list: the environment wins, `switched` only for a rebuild, regions, `lost`, `unprotected`, places over all pairs together (the environment's count in every region).
- `config.mjs`: the exported helpers keep the messages and the checks. `withDeadline` moved unchanged.
- The Drizzle tables match migration 3105 column for column, with its checks.
- Tests: real assertions, none weakened. Nothing copied from elsewhere, so no `THIRD_PARTY.md` row. No secret, no stub, no scope of a later step.

## Notes, nothing to repair here

- `region` is a serving region: `ca` or a misspelt region gives an empty list without a word. TS7CS04 names the refusal of an unknown region; it has to come before the load.
- The reads are limited to 5 s each, not together, as the builder's report says.

## Run by the reviewer

Verify: exit 0 in 1691 s

- That was the second full run (1,572 test files and 59,908 tests passed; 26 files and 48 tests skipped). The first ended with 1 after 1613 s, with one test red: `packages/server/test/connectors/call.test.ts`, "takes an exclusive lock on the connection and call tables while the server answers" (40P01). It passes alone, this step touches no connector code, and it is already in `autobuild/FINDINGS.md` (18 and 22 December 2026). No line was added there, because a reviewer writes only this report under `autobuild/`: it was red in 1 of 2 full runs.
- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- `node autobuild/steps/ts7c-checks.mjs tests` with the six files of the brief and their minimums, and `switch.test.ts` and `switch.slow.test.ts` of tools/standby: ok, 124 tests of 8 files passed, none skipped.
- `node tools/checks/frozen.mjs`: ok, 53 files.
- Not run: `switch-back.slow.test.ts`, the browser suites.
