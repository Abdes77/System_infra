# TIP14S05a · The browser test takes away the record it makes

## Outcome

`panels of modules on a record page` in e2e/a11y/client.spec.ts leaves no record behind, also when it fails half-way. The acceptance run was red twice (211 passed, 2 failed): the test makes a company on acme and never removes it; it runs before e2e/skeleton.spec.ts:81 and e2e/smoke.spec.ts:68, which expect the ten seeded companies and got eleven.

## Read

- e2e/a11y/client.spec.ts, the test `panels of modules on a record page` (about lines 125-215)
- e2e/skeleton.spec.ts:75-95, e2e/smoke.spec.ts:60-110 (only read)
- how other tests clean up: e2e/crm.spec.ts:35-55 and its use, e2e/support.spec.ts:205-220

## Owns

- e2e/a11y/client.spec.ts; one line in docs/DECISIONS.md under the TIP14S04 section if there is something to decide

## Do not change

- e2e/skeleton.spec.ts, e2e/smoke.spec.ts, the helpers, the playwright configuration, any product code. The import in line 6 of client.spec.ts and the landing check after payment stay (the branch of TUI01 replaces them).

## Interfaces

1. The company is removed with `records.remove` (its id and `expectedVersion`) in a `finally` or an `afterEach`, by the same signed-in person, and the answer is checked. A failure of the clean-up must not hide the failure of the test. Every assertion and scan stays; no test is skipped, retried or given a longer time.
2. Look through the whole file and the other tests this track changed for anything else that stays behind on a seeded workspace (`git diff 0f415bde3 HEAD -- e2e`).
3. Rule 14: nothing to search for.
4. `pg_ctlcluster 16 main start`; then `pnpm test:e2e e2e/a11y/client.spec.ts e2e/skeleton.spec.ts e2e/smoke.spec.ts`, alone, in the background. No full `pnpm verify`: the next step runs it.

## Done when

- those three files pass in one run, in this order of the suite, and the report has the line `Browser: exit 0 in <seconds> s, <n> passed` at the beginning of a line
- a forced failure after the record is made (tried once, then taken out) still removes the company: say in the report how that was seen
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; no server or browser is left running

## Out of scope

- The full suites and the documents (TIP14S05b).
