STATUS: DONE

# TIMPV1S03: the kit first: cases, a made-up source and one that breaks each rule

No full verify: the runner is written by TIMPV1S04, so 87 of the 111 tests of `kit.test.ts` fail on purpose and `pnpm verify` cannot pass. It was not run.

**Not finished, by agreement:** `packages/server/src/intake/sources/run.ts` is the contract only. `openSource`, `askSource`, `readPage` and `readSlice` are typed and documented; each body throws `source runner: built in TIMPV1S04`.

## Done when

All ten commands of the step's plan entry were run after the last change to the code and `docs/DECISIONS.md`; each exits 0.

| Item | Command | Result |
| --- | --- | --- |
| The gate's reading of `kit.test.ts` | the plan's vitest and node command | exit 0. 38 cases: 2 pass, 36 fail. 58 broken sources: 7 pass, 51 fail. Harness: 15 pass. Every failure carries only the fixed text; nothing is skipped |
| All 38 case ids | the plan's node command on `cases.ts` | exit 0 |
| Contract of `run.ts` | the plan's grep | exit 0 |
| Type check of the kit | `pnpm exec tsc --noEmit -p .tmp/kit-ts.json` | exit 0 |
| Connector tests | `pnpm test packages/server/test/connectors` | 11 files, 221 tests pass |
| The four test files of S02 | `pnpm test` with the four files | 4 files, 148 tests pass |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each (45 s, 6 s, 94 s) |
| Decisions | `grep -c '^- TIMPV1S03:' docs/DECISIONS.md` | 8 |

| V line | Where it is, and the test that proves it |
| --- | --- |
| V1 | `[http-500]`, and `refusedWith` for 401, 403, 404: what `ctx.call` answered the source is written down and must hold the status. Broken: `ends-at-500` |
| V2 | `[deep-nesting]` (broken: `skips-deep-values`), `[empty-body]` for 204, 304 and an empty 200 (broken: `needs-a-body`). Harness, passing now: "writes 10,000 levels into a good answer" |
| V3 | `[bad-text]`: U+0000 and lone surrogates in a cell and in an id, and an id that becomes empty. Broken: `makes-up-ids`, `escapes-bad-text` |
| V5 | `[switched-off]`: disabled, then removed, inside `onPage`, for both entries. Broken: `refused-when-off`, `signed-in-ends-when-off` |
| V6 | `[account]`. Broken: `hides-the-account` |
| V8 | `[notices]`: sums by code, object and column, codes and keys only. Broken: `silent-about-rows`, `vendor-text-in-notice` |
| V9 | `[three-pages]` (broken: `one-big-page`), `[row-deleted]` between the first two pages and before the last (broken: `trusts-the-offset`) |

The tests of this table are red until S04, except the one marked as passing now.

Passes without the runner:

- `only-reading-operations` and `policies`: they look only at what `build` returns.
- The seven broken sources of those two: `deletes-files`, `no-timeout`, `timeout-over-pace`, `no-answer-size`, `larger-answers`, `follows-redirects`, `names-a-host`.
- The 15 tests of `kit harness`: the faults, the echo, the judge of requests, the fake, the clock, the figures and the new option of `oauth-fake.ts`, through `callConnector` and the real gate.

## How the cases were tried past their first runner call

Red tests alone cannot show whether a case is hollow. I wrote a throwaway runner in the session's scratch folder, put it in the place of `run.ts` for each trial, and restored the contract afterwards (compared with `diff`). It is not in the repository and is not S04's work.

- With it, all 111 tests pass: every case for the sample, every broken source caught by its case and for its own reason (`because` in `breakers.ts` must match the message).
- Figures of that run: 18 rows, 8 pages, 16 stops, 551 requests, 3 planted; `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0. The slowest cases took 0.7 to 1.6 s over the trials.
- 18 wrong versions of that runner were tried. The kit went red for 16. Two stayed green: a runner that does not compare the columns, and one that checks neither columns, row lengths nor the number of rows. The kit checks columns and row lengths itself, so a wrong source is still caught, but **these runner checks need tests in S04's `run.test.ts`**.
- The trials found faults in my own first version, now repaired: a page read again was not compared with the one that could not be saved; the sample cleaned ids itself, which hid a runner that does not; a finding made while saving a page was swallowed; the echo used a form the gate does not clean.

Not covered by the kit, so for S04's `run.test.ts`: `maxCalls`, a call after its question ended, the limits of rows, bytes, cells, cursor and mark, `waitMs`, halving after two timeouts, and V4 (time and token refresh).

## For the next steps

- A new source needs a `SourceFake` (documented in `kit.ts`; `fakes/sample.ts` is the example). `edit` writes a next place or a changed row in the vendor's own form; every other fault is the kit's.
- `inputs` must together use every query name an operation can send: the attack cases refuse any other.
- `.tmp/intake-sources/sample.json` holds `null` for what no case counted, so it is not all numbers until S04. A kind the vendor lacks is said under `notes` there.

Deviations:

- `never-ending` does not read 5,000 empty pages, which would take far over 5 s. It reads four, checks the count, and goes on from saved states with 4,990 (must go on) and 1,000,000 (must stop).
- `http-403` and `http-404` refuse the first page only, since S06 reads a 403 in the middle of a read as overuse. 401 is tried in both places.
- The attack texts have one more than the brief lists: a value that adds a query name.
- `stops` counts both entries, so it is twice `pages` for the sample.
- The very first run of `kit.test.ts` took 66 s and ended with vitest's hint about a hanging process. It did not come back in later runs (12 to 14 s); the cause was not looked for.

Skipped: none; this step has no live check.

Rule 14: no search. The kit is specific to this platform; it reuses `startTestServer`, `createTestEgress`, `startFakeVendor`, `seedTenant` and `needles.ts`. No package added, no file copied.

UI deferred: none.
