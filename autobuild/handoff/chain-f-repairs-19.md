# Chain F repairs 19: the speed test of intake's decide step (Q40.614)

Branch `chain-f-repairs-19`, local, from main 25691b4a5d. Brief: `autobuild/handoff/REPAIRS_D3/BRIEF.md` on chain D's branch. The change is chain D's commit 6bde0f2b98, read and taken as it was; nothing of this is pushed.

## Result

The repair is real but small: the best round falls by about 14 % (1,120 to 1,256 ms before, 1,003 to 1,142 after). The aim "far below the limit" is NOT reached: about half of the limit. **The case can still go red under heavy load, by its 30 s clock limit, not by the 2,000 ms.** The 2,078 ms of track TUI08 was not reproduced: no best round before the repair was over 1,256 ms.

## Where the time went (processor profile and timers, before the repair)

- About 960 ms a round outside vitest: `decideRecord` 760 to 800, `matchRows` about 200. Building the rows is outside the measured span.
- Hashing is the largest part: 500,000 hashes alone take about 320 ms. Each is needed: the base in the answer, or the comparison with the base kept.
- `canonicalJson` for amounts and lists was the avoidable part. The repair writes plain ones with `JSON.stringify`: `decideRecord` 760 to 800 down to 580 to 600 ms.
- Tried and dropped, no gain: `matchRows` without its one-element copy and without the iterator.

## CPU of the three rounds, in ms (load: one minute average at the start; 4 processors)

"Alone" is the file alone, but the machine was never quiet: other chains worked on it. "Loaded" is beside eight busy loops of node. "Clock" is red with `Test timed out in 30000ms`; the message was read in full for one loaded run after the repair and is inferred for the others, whose best round is under the limit.

| Alone, before: load | rounds | result | Alone, after: load | rounds | result |
|---|---|---|---|---|---|
| 16.76 | 1265, 1182, 1120 | green | 42.03 | 1564, 1045, 1009 | green |
| 16.34 | 1547, 1167, 1165 | green | 40.33 | 1511, 1035, 1003 | green |
| 16.61 | 1578, 1168, 1163 | green | 43.21 | 1150, 1142, 1986 | red, clock |
| 17.51 | 1663, 1200, 1180 | green | 49.15 | 1456, 1020, 1003 | green |
| 18.52 | 1317, 1519, 1256 | green | 49.18 | 2425, 1031, 1872 | red, clock |

| Loaded, before: load | rounds | result | Loaded, after: load | rounds | result |
|---|---|---|---|---|---|
| 18.03 | 1698, 1228, 1191 | red, clock | 50.32 | 1129, 1337, 1042 | red, clock |
| 23.83 | 1618, 1198, 1206 | red, clock | 40.33 | 1231, 1366, 1159 | red, clock |
| 29.52 | 1589, 1224, 1218 | red, clock | 30.73 | 1458, 1024, 1051 | red, clock |
| 56.99 | 1582, 1185, 1598 | red, clock | 35.70 | 1604, 1192, 1086 | red, clock |
| 50.65 | 1555, 1175, 1199 | red, clock | 39.84 | 1716, 1272, 1086 | red, clock |

The runs after the repair had more load than those before, so the two columns are not taken under equal conditions.

## The same answers

`node autobuild/handoff/REPAIRS_D3/compare-old-new.mjs 60000 <seed> 25691b4a5d`, seeds 40614 and 1919: 120,000 generated records, 359,971 fields, 0 differences.
By reading, one difference outside the stored values: a boxed `new Number(5)` here against a plain 5 there was "same" and is not any more. The type `Stored` has no such value. The script tries odd values with `fieldHash` only, so it does not show this.

## Checks

- typecheck of `@erp/server`: 0. Biome on `packages/server` and the hand-over folder: no error, 28 warnings and 13 infos. `pnpm check`: ok.
- Intake tests of `packages/server` on a private database: 2,094 of 2,099 green at load 27 to 40. The five others (four over their clock limit, one speed case of `ai-map-request.test.ts` at 1,175 of 1,000 ms) are in four files, one of them `decide/fields.test.ts`; those four files run again at load about 17: 322 of 322 green.
- Not run: the full verify, K1 `--gate`, the load of the whole server suite.

## Open

1. The independent review (brief, step 6), ordered by the chain session.
2. The 30 s clock limit of the case. It contradicts the test's own header (other work must not decide the result). I did not raise it. Proposal: name the file in `ALONE_FILES` of `vitest.config.ts`, as `implies.test.ts` is; that is outside the brief's limits.
3. One slip: the first run of the speed test used the normal configuration, whose global setup went to the SHARED cluster at 08:32 UTC. It applied main's migrations 3020 to 3023 to `erp_multi_platform` and `erp_moved_platform`, closed 1 stale test tenant and may have replaced the scratch template of another checkout, as every test run does. Not undone. Later runs used no database or the private one.
