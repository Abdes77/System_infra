# Independent review of the warm start repair (item 1, c1e5190ec)

By an agent on the stronger model that did not see the work, in a worktree of its own, 24 December 2026, two rounds.

**Verdict: approve.** The first round said "approve with changes": one missing test (its finding 1). The second round found it closed.

## Findings
1. A wipe skipped only when the browser says offline turned no test red. Closed: four cases in `packages/runtime/test/offline-app/wipe.test.ts`.
2. The guard `first` of `startOfflineApp` was held by no test. Closed: `apps/client/test/offline-start.test.ts`, "stays offline after a failure it heard".
3. Low, read only: `me.get` answered, then the background `device.open` got no answer before anybody listened: the page begins online and corrects itself at the next failed request. Not repaired.
4. Low, read only: with a hanging network the start can take the full 2.5 s. Recorded in docs/DECISIONS.md, K4R1.
5. Low, read only: a connection that breaks between the answer and the loading of `offline.ts`. No copy is shown that the server did not just confirm.
6. Second round: "another user" with a browser that says offline had no unit test. Closed after the review: `boot-offline.test.tsx`, "shows and keeps nothing of the copy when that device.open names another user" (not seen by the reviewer).

## Planted faults, each alone
| Fault | Red tests |
| --- | --- |
| The old line back (offline and no grant: `device.open` not asked) | 10 |
| The answer not reported to the connection | 1 |
| The answer reported for a start without a connection too | 4 |
| The wipe after a refusal left out when the browser says offline | 6 |
| `wipeOnRefusal` left out when the browser says offline | none, then 4 |
| `wipeOnRefusal` removed | 6 |
| `store.wipe` removed | 27 |
| A second offline start after no answer | 1 |
| The guard `first` removed, or always true | none, then 1 |
| Another user than the stored profile: the check removed | 3 |
| Another user: the first one's copy kept | 2 |
| Another user: the check skipped only when the browser says offline | none; see finding 6 |

## Proved by running
- The unit tests of the device copy, offline use and the client on the commit (all pass) and with the parent's sources (exactly the 6 new tests red).
- `e2e/perf/warm-start.spec.ts`, unmodified, where the only interface is loopback: passes on the commit, fails on the parent (`only 'config' left after 45 s`).
- `e2e/device` on the commit, ordinary network: 14 passed. `e2e/device/wipe.spec.ts` with loopback only: 7 passed.

## Only read
- `e2e/device/says-offline.spec.ts`. Its case "the server refuses the user" alone would not catch a wipe missing in `boot.ts`, since the client also wipes on `UNAUTHENTICATED`; the unit cases do. No case shows a hanging server, a grant whose window is over, or a browser other than Chromium.
- Findings 3 to 5; the server side of `device.open`.
