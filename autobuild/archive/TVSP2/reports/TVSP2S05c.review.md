No changes needed.

# Review of TVSP2S05c

No product or test file was changed by this review. No frozen contract file was changed by the step.

## What was checked

- **`feed/memory.test.ts`**: all 1,000 polls still go through `createApp`, ten at a time, and every answer is compared. What is given up is as the report says: in each round of ten, one poll asks the sign-in library and nine share its answer. The statement counters still see that path. Proof: with a tenant read added for a moment to the remembered question (undone after the run), the case failed with `statements: 200` (two questions in each of 100 rounds). The raised tenant limits only stop the `over.*` usage writes.
- **`request-path.test.ts`**: every tenant procedure is still called, in the same order, one after another, and judged under its name. The answers are forgotten after each `lockExempt` procedure, so a changed session would still be seen by the next call.
- **`remembered-sign-in.ts`**: works on an instance of its own (`createAuth({})`), so the shared one is untouched. The key holds the headers (cookie and host) and the query, so members and tenants never share an answer.
- **`keepParsed`** (product source, not in the protected list): behaviour is the same. Migration of an older format copies only the top level, so its objects were already shared with the document in `layerCache`; only `layerOf` names documents; a failing document still throws every time. Four unit tests cover it.
- **`0301_record_links.test.ts`**: the link points at the real step file, and `loadSteps` still checks its name, id and `run`. That all step files load is still tested in `packages/db/test/migrate/online.test.ts`.
- **`page-data-settings.test.tsx`**: the 400 ms (no loading text) and 1,200 ms (loading text) checks stand on either side of the router's 1,000 ms delay as before.
- No assertion reworded or removed, no limit raised, no work moved into a hook to get under a limit, no secret, no copied file, no stub.

## Noted, not changed

- Minor: in the pending-view cases `pause(500)` now comes before the last `vi.waitFor`, so the data may appear up to about 500 ms later on the fake clock than the old 1,000 ms allowed. The router's shortest showing time is 500 ms and is not set by this product, so nothing the case is about is lost.

## Commands run

- `guards.mjs`, `loosening.mjs`, `scripts.mjs`, `report-lines.mjs`, `verify-line.mjs`: ok
- `step-files.mjs` with the eight files of the plan: 114 tests passed, 0 skipped, in the ordinary and in the split mode
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `under-load.mjs --runs 5`: 402 case 5/5, max 1,674 ms (limit 5,000); 1,000 polls 5/5, max 5,322 ms (limit 18,000); builder scripts 5/5, max 3,079 ms (limit 5,000)
- `clean-db.mjs`: run last

Not run: the full `pnpm verify` (the brief tells the reviewer not to; the builder's full run stands, since nothing changed after it), `sensitive-k.mjs` and the 20 runs under load (the gate runs both).
