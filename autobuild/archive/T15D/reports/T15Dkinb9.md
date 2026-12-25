# KINB9 on track T15D: when it became slow (for the keeper's bisect)

Test: `packages/server/test/inbox/ai/kpi.test.ts`, 20 conversations, p95 at most 8,000 ms. All readings on one container (4 CPUs), inside a full `pnpm verify`.

| Verify of | Ended (24 Dec unless said, UTC) | Main it holds | p95 | Time of the test |
| --- | --- | --- | --- | --- |
| T15DS01 to T15DS06 | 23 Dec 08:41 to 22:37 | dac7efae5, S06: 7e4746361 | 6,923 to 7,527 ms | 16.4 to 23.3 s |
| T15DS07 | 02:29 | 7e4746361 (by T14N 378740928) | 6,758 ms | 16.3 s |
| T15DS08 | 04:26 | the same | 7,092 ms | 18.0 s |
| T15DS09 | 05:21 | the same | 6,728 ms | 15.4 s |
| T15DS10 (last before) | 08:31 | the same | 7,265 ms | 18.8 s |
| **merge 3** (first after) | 09:57 | **f1fd90d20** | 7,783 ms | **32.6 s** |
| T15DS08b | 14:46 | f1fd90d20 | 7,123 ms | 28.5 s |
| T15DS11 review, run 1 | 18:35 | f1fd90d20 | 8,053 ms (red) | 33.7 s |
| T15DS11 review, run 2 | 19:32 | f1fd90d20 | 8,045 ms (red) | 33.9 s |

- The commit that merged f1fd90d20 is **80a0abf1b** (24 December, 09:05 UTC; its first parent 81414c9e8 is the last fast state).
- Last fast main: **7e4746361**. First slow main: **f1fd90d20**. To bisect: `git log --first-parent 7e4746361..f1fd90d20`. That range also holds T14F and T14N as merged into main; this branch had both before merge 3 and was fast with them.
- The file alone, on 24 December at about 19:38 UTC, whole vitest run and the share of it spent in tests: untouched main f1fd90d20 61.2 s (75 %, about 46 s); untouched main 41cc376f6 65.1 s (69 %, about 45 s); this branch 38.8 s (86 %, about 33 s) and 54.0 s (88 %, about 48 s). All four passed. The quiet reporter does not print p95 when a file passes, so there is no p95 for them.
- p95 holds the 5 s the test adds for the wait, so the part that grew is what is above 5,000 ms.
