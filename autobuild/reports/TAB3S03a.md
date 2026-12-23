STATUS: DONE

TAB3S03a: `@erp/experiment-rules` answers the five questions (`modeInForce`, `valueFaults`, `ENGINE_LIMITS` with `withEngineValues`, `touchEffect`, `applyRefusal`) in the new `src/policy.ts`.

Done when

1. `pnpm test packages/experiment-rules`: 17 files, 400 tests passed. `test/policy.test.ts` holds the hand-written tables of `touchEffect` (3 states x 2 watchers x dropped or not, 4 versions x 4 kinds each), of `applyRefusal` (open gate: 10 verdicts x 4 origins x 3 measures; closed gate: version, mode and complete, the same for every verdict and measure) and of `modeInForce` (36 cells), each fault of `valueFaults` alone, missing and wrongly typed members, and the three `fast-check` properties with seed 4303.
2. KTB6 and its planted faults: see `Proof:`.
3. `git diff` shows no change of an existing function: in `limits.ts` only `export` before `isOfType`; `contract.ts` and `index.ts` only gained lines. `pnpm check:imports`: "imports ok: 3811 files, 18344 imports". `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
4. One full `pnpm verify`: see `Verify:`.

Verify: exit 0 in 1686 s
Proof: `KTB_STEP=TAB3S03a node tools/kpi/experiment-rules.mjs --only KTB6 --gate` exit 0, "KTB6: target met; 0 of 100,000 broken", 16.5 s; `--only KTB6 --plant all --gate`: "24 of 24 found".
Rule 14: nothing generic (the rules of this product only); `isOfType` and `isKey` of the package are used again.
Settled details:
- `valueFaults`: `path` is the key itself; one fault per key; a value has to fit every limit that shares its code; a `min` or `max` that cannot be compared with refuses; `values` that is no object (also an array) throws a `TypeError`.
- `withEngineValues` throws a `TypeError` without an object of values, so that a forgotten list never becomes the wider defaults. An own stored member wins even when unreadable (`checkFacts` then refuses a challenger with `waived: []`).
- `ENGINE_LIMITS` and each of its specs are frozen.
- `touchEffect` follows the brief literally: a `state`, `watchedBy`, version or kind it cannot read is `count` (the act is refused already); a missing `dropped` list is `drop`; `return` only for a challenger that is the winner.
- `applyRefusal`: a `by` that is none of the four answers `staff_only`; only `verdict: null` means "no verdict", anything else needs a readable `drop` list (no holes), else `no_winner`. As the brief's order says, version `a` passes for a kind with a `share` or `rate` goal and no verdict.
- No transaction was added, so the lock table is unchanged.
For later steps: the names and signatures are those of the brief, all from `@erp/experiment-rules` (`Mode` and `Origin` are types). `valueFaults` and `withEngineValues` can throw as said above. `withEngineValues` is for the check of a start or a stage only; `limitsComplete` gets the stored values.

For the reviewer: `takes` in `policy.ts` reads the key form `<code>:<CUR>` that `staffLimit` in `limits.ts` builds; it is stricter (three capital letters) because it judges what staff may save.

Deviations: none. While formatting I ran Prettier by mistake, which rewrote files of the package; their committed content was written back (`git show HEAD:<file>`) before the edits were made again and formatted with Biome, so `git status` lists only this step's files.
Skipped: none.
Flaky: none.
