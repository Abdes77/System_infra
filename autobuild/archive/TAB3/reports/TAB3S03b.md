STATUS: DONE

# TAB3S03b: reading modes and limits (`policyOf`, `tenantOff`, `limitsOf`, `policyFrom`, new refusals)

Attempt 2. The code and tests are those of attempt 1, read again against the brief and left as they were; every command below ran again in this attempt. No file under `autobuild/steps/` was edited (`git diff HEAD -- autobuild/steps` is empty).

## Done when

1. **Need.** `node autobuild/steps/tab3-checks.mjs needs TAB3S03b`: "TAB3S03b has what it needs (TAB7, TAB1S08c)", exit 0.
2. **`packages/server/test/experiments/policy.test.ts`** holds each case the brief names:
   - 50 callers at once make one read, and nothing is read for 10 seconds: "makes one read for 50 callers at once, and none for 10 seconds", and the same for `tenantOff`
   - a failed read keeps the old `readAt`: "keeps the old answer and its readAt when a read fails, and tries again at the next call", "says the time of the oldest read when only one of them fails"
   - `fresh` throws: "fresh reads now, is kept, and throws when its read fails, also with an old answer"
   - two kinds and two tenants: "never mixes two kinds, whichever is read first", "is kept by kind and tenant, and never mixes two of them"
   - `rev` 0: "reads a row that only a lock made like no row, of a kind and of a family"
   - the engine's two values: "needs the two values of the engine for a kind the engine watches, not for another"
   - a new currency: "is incomplete as soon as a currency comes into use"
   - `follows`: a chain, a circle, an automation registered or not, any other kind that is not registered
   - also: the bound of 1,000 pairs, the seams of open.ts and policy.ts undone together, and one case with the real database functions
3. **`kinds.test.ts`** has the five new refusals (key `family:…`; limit code over 76 characters, with `:`, beginning `engine.`; per currency for the scope `tenant`), each thrown in a test process with exactly its `{ path, code }`, and each left out and reported once in a hosted one.
4. **Commands.**
   - `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: `Test Files 15 passed (15)`, `Tests 416 passed (416)`, exit 0; `open.test.ts` is unchanged
   - `pnpm check:imports`: `imports ok: 3903 files, 18734 imports`, exit 0
   - `node tools/checks/experiments-imports.mjs`: `experiments-imports ok: 1571 files; only listed files import the engine`, exit 0
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
   - the full `pnpm verify` through `tab3-verify.sh`: `VERIFY-END exit 0 in 1465 s`, 1,646 test files, 63,754 tests

Verify: exit 0 in 1465 s

Rule 14: nothing generic. The cache is the one open.ts already had, moved to kept.ts; the rules are those of @erp/experiment-rules. Nothing was searched or copied.

Settled details:
- A chain of `follows` that ends at a key that is neither registered nor begins `automation:` gives `staff_first`, whatever row that key has, because nobody can say its family. A chain takes mode and family of its last kind only.
- Codes of the new refusals: `reserved` (key `family:…`, limit code `engine.…`), `length` (over 76 characters), `format` (a `:`), `scope` at `limits[i].value.per` (a tenant's kind).
- A kind with a limit per currency but without `currencies`, or while that names none, is incomplete. `currencies` is asked only when a limit is per currency; it is kept 10 seconds like the rows, and its read counts for `readAt`.
- For a kind that follows another, `policyOf` reads the last kind of the chain too, and takes the families' rows from that read. A plain kind stays at one call of `experiment_policy`.
- Each cache keeps 1,000 answers. The seams share one clock; the undo of either puts the clock and the reads of both files back.
- The transactions table gets no new line: this step only reads.

For later steps:
- Track TAB5: `TestKind` has two new optional members, `subjects?(read: Reader): Promise<readonly string[]>` (whose version in use a save of the list looks at) and `currencies?(read: Reader): Promise<readonly string[]>` (in use now; a kind with a limit `per: 'currency'` needs it, or its list is never complete).
- Track TAB5: `defineTestKind` now refuses the five things under "Done when" 3. In a hosted app such a kind is left out and reported, not thrown.
- `LimitSpec`, `Facts` and `FactValue` come from `@erp/experiment-rules`; `@erp/server/experiments` still exports the three types.
- `policyOf` and `tenantOff` take connections of their own: never call them inside a platform transaction (`policyFrom` is for that).
- TAB3S03c: which key a followed kind ends at is decided by `modeKeyOf` in policy.ts, which is private. `policyIn` needs it to know which rows to lock: export it to the folder, not through index.ts, and do not write a second one.
- `policyOf(...).off` covers all and the kind; a tenant's own switch is only in `tenantOff`.

Deviations: none.

Skipped: nothing.
