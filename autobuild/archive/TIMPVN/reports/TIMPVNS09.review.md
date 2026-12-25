# Review of TIMPVNS09

Four problems found and fixed, none serious. All are in `packages/server/test/live/intake-notion.live.test.ts`. No file under `src`, no protected path and no frozen contract file changed. Nothing was sent to Notion.

## Found and changed

1. **Low to medium: the sealed token could stay in the local database.** The connection was removed only in a `finally` of the run. When the 30 minute limit of the test ends a run, that `finally` is not reached, although the head of the file says the connection is removed. `afterAll` now removes it if the run did not, as the live test of Pipedrive does.
2. **Low: a false reading of the order.** With two refused queries or an empty table the line said `same order 1`. It now gives both statuses, and `1` only when there are rows.
3. **Low: a question left open.** "Are the pieces of one text one item in a rollup" was noted for `rich_text` only. The connector's cells treat `title` the same way, and a rollup often shows titles. Both are noted now.
4. **Low: a trivial count.** For an answer that is a single `property_item` the property's own id was counted as "rollup items with its id". Only the items of a list are counted now.

`autobuild/reports/TIMPVNS09.md` has one new paragraph that names the test file by its full path as changed after the full run, as the brief asks.

## How the changes were tried

A temporary copy ran the body against the fake (made-up token, `createTestEgress` on 127.0.0.1 set first, no `egressFromEnv`) and was deleted:
- `full` 71 requests and `wide` 18 requests, no failure; the same figures as in the step's report.
- `wide` with `tiesByProperties` (the fake orders rows of one minute differently per property list): `same order 0`, so the check can see the fault.
- A run stopped by a short time limit, a failure made on purpose: the connection was still there, and `afterAll` removed it.
- The planted token was not in the output.
- Not shown by the fake: a rollup over titles, and a rollup answered as a single `property_item`. Those two lines (3 and 4) were only read and type-checked.

## Checked, no change

- **Can anything leave before the terms line is ticked?** No. The one call of the run stands behind `lockOf` in `liveRun`, and the live test itself is skipped by the same function. No line, unticked, another item, an empty answer and a "no" all lock.
- **Does it print a token, name, title, address or id?** No. Every printed line is a count, a status, a length, a time in ms, one of our codes or a code point. An unexpected error gives its class only.
- **Rows of the log.** KIMP20, KIMP21 and KIMP22 agree with `.tmp/intake-sources/notion.json`; the K6 row agrees with `autobuild/kpi.json`; four rows added, none changed.
- `.env.example`, the DECISIONS lines and `docs/acceptance/suites.json` are as the brief asks.

## Run after the changes

| command | result |
| --- | --- |
| `env -u INTAKE_NOTION_TOKEN pnpm test:live intake-notion` | exit 0, its line printed, 2 passed, 1 skipped |
| `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion` | exit 0, stops at the terms, 2 passed, 1 skipped |
| the same file through `vitest run`, without `ERP_LIVE` | exit 0, 2 passed, 1 skipped |
| `tsc --noEmit -p .tmp/notion-ts-TIMPVNS09.json` | exit 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| the gate's proof of the full run | `full run proved` |

Not run, as the brief says: the full `pnpm verify`, K6 and the suites. So the full run of 3435 s is older than these changes to the live test.

## Left as it is

- **The shell is 0.42 kB larger than at the start** (319.82 against 319.4 kB), so "not worse than at the start" is, read strictly, not met. The step's report says so. The command's limit of 350 kB is met.
- **Lock 3 is `ERP_LIVE=1`, as the brief defines it.** Someone who exports that variable in the shell, has a real token there and a ticked item with `Answer: yes` would also start the live run with `pnpm verify`. All live tests that use the variable share this; nothing opens before the terms are answered.
- TIMPVNS10 must indent the line `Answer:` inside the item TIMPVN-1; written at the start of a line it keeps the test locked.
