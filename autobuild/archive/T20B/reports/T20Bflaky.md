STATUS: DONE

# T20B: root cause of the two intermittent failures

## 1. Security: "network: 3" of cross-cutting.test.ts (run 18)

**No request got past an allow-list. The fault is in the test's helper, not in the product and not in this track's world.ts. Main has the same test fault.**

Finding: T20B-F14: packages/server/test/isolation/cross-cutting.test.ts, "network: 3. signin.networkSet on A leaves B's row and B's cached policy as they were": the test drew B's cached and B's stored network independently from 256 `/24`s, so one run in 256 they are the same network, and the address it expects to be refused is then in the list; repaired in `packages/server/test/network/support.ts` (`randomNetwork` draws without repetition). "network: 4" had the same fault with its `netA` and `netB`. Main (4f3f199b) has it too.

**Cause.** The case caches list `cached` for B, writes list `stored` behind the process's back, then expects `stored.inside` to be refused by the cached list. `randomNetwork()` used `randomInt(256)` for each network. When both are the same `/24`, `stored.inside` lies in the cached list and 200 is the correct answer. `harden.test.ts` already guards against this with its own `anotherNetwork`; the cross-cutting cases did not.

**Evidence**

The addresses drawn in run 18 were not logged, the test database was rebuilt since and the WAL recycled, so the collision in run 18 itself is inferred: from the reproduction and from ruling out the other ways to a 200.

| Bodies of the case run | Networks equal | Failed |
|---|---|---|
| forced equal (3) | 3 | 3, same error, same assertion and column as run 18 |
| real draws (1,800) | 6 | exactly those 6 |
| real draws, networks different | 0 of 1,794 | 0 |

The 1,800 ran in a scratch copy, in two processes at once, with three busy loops on 4 cores, 0 to 40 ms of random delay added to every policy read, and (for the first part) the other isolation and network files beside them. 1,800/256 = 7.0 collisions expected, 6 seen.

Other ways line 1139 could answer 200 in run 18:

- *Cached list expired (30 s) or forgotten between lines 1138 and 1139.* The whole case took 290 ms. The wall clock did not jump: start 17:53:19 plus vitest's 1,723 s is 18:22:02, the log was closed at 18:22:03. Nothing in the file forgets B's list there; `forgetNetworkPolicy` deletes one tenant's key.
- *B without the feature `signin.network` (a fail-open reading).* "network: 4" ran next on the same app, within the 30 s its features are cached, and `signin.networkGet` on B answered 200 without a row, which it does only when the feature is held (`situationOf`).
- *Failed policy read.* It throws; `networkRefuses` has no catch and no older entry is served (read in `network-policy.ts`, `middleware/session.ts`).
- *Wrong key or shared cache.* The key is the tenant id; the 1,794 loops check it across A and B.
- *world.ts building A and B at once (24a4cb80).* The networks are drawn in the case, after the world is built, and the 1,794 loops ran on that world.

Known and by design, not the cause: another process sees a changed list within 30 s.

**Repair** (`packages/server/test/network/support.ts`): one random order of the 256 `/24`s per process, walked through, so 128 networks in a row share nothing, `outside` addresses included. No expectation, retry or time limit changed. New `packages/server/test/network/support.test.ts` checks it: green with the repair, red 3 of 3 with the old helper.

**Main:** `cross-cutting.test.ts`, `support.ts`, `harden.test.ts`, `network-policy.ts`, `middleware/session.ts`, `middleware/network.ts` and `signin-network.ts` are byte for byte the same on main 4f3f199b. The chain session should take the two files of the repair; until then "network: 3" and "network: 4" each fail about once in 256 runs there.

## 2. "backs off 30, 60, 120 and 120 seconds" of feed.test.ts (run 19)

Finding: T20B-F15: packages/runtime/test/feed.test.ts, "the poller: timing > backs off 30, 60, 120 and 120 seconds within ±10 % after errors, then goes back": the test's clock step lets a sixth poll in when the four random waits are short, one run in 768; not repaired because this track may not change packages/runtime, patch below. Main has it too.

**Cause.** The test advances 363 s, the longest four waits together. The fifth poll comes at 330 s + J and answers, so the sixth comes 60 s later: inside the step when J <= -27 s. J = 3a + 6b + 12c + 12d with a..d uniform in [-1, 1], so the chance is 6^4 / (4! x 3 x 6 x 12 x 12) / 2^4 = **1/768**. The poller is right.

**Proof** (scratch copy, `Math.random` fixed or real):

| `Math.random` | J | old test | patched |
|---|---|---|---|
| 0 | -33 s | fails, 6 calls | passes |
| 0.09 | -27.06 s | fails, 6 calls | passes |
| 0.0925 | -26.9 s | passes | passes |
| 0.5 and 0.999999 | 0 and +33 s | passes | passes |
| real, 20,000 runs | | 20 failed (26 expected) | 0 failed |

**Patch** (`git apply --check` passes; the patched file: 21 of 21 tests, biome clean). It steps from poll to poll, and every assertion stays:

```diff
--- a/packages/runtime/test/feed.test.ts
+++ b/packages/runtime/test/feed.test.ts
@@ -180,7 +180,9 @@
     for (let i = 0; i < 4; i++) feed.queue.push(new FakeApiError('INTERNAL_SERVER_ERROR'));
     start(feed);
     await flush();
-    await tick(33_000 + 66_000 + 132_000 + 132_000);
+    // From poll to poll: after the longest four waits together (363 s), four short ones would
+    // already have let a sixth poll in, 60 s after the fifth.
+    for (let i = 0; i < 4; i++) await vi.advanceTimersToNextTimerAsync();
     expect(feed.since).toHaveBeenCalledTimes(5);
     const [a, b, c, d] = feed.gaps() as [number, number, number, number];
     expect(a).toBeGreaterThanOrEqual(27);
```

## 3. The `pnpm kpi:k1 --gate` failure at 8efacd7d

Not explained by item 1: that commit does not contain T12F (`bbc41ac75` is no ancestor, and its cross-cutting.test.ts has no `randomNetwork`), so the case did not exist. feed.test.ts is not in the K1 suite. The cause stays unknown. A K1 run after the merge could fail by item 1 until this repair.

## Commands run

- `npx vitest run packages/server/test/network packages/server/test/isolation/cross-cutting.test.ts packages/server/test/isolation-inputs`: 7 files, 191 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- `git apply --check` of the patch: ok.
- Not run: the full `pnpm verify` (as told) and `pnpm kpi:k1`. Two files under packages/ changed, so the hash of earlier full runs no longer holds.

Seen under my own load: beside the two loops and the busy loops, the 60 companion files had 4 failed tests in 2 files. Three (`config-conversion.test.ts`, and "hosting: 1" and "hosting: 4" of `hosting.test.ts`) hit the 5 s limit. "hosting: 5" then found an `active` row, which fits the timed-out "hosting: 4" still running, not proven. `config-conversion.test.ts` also had one PostgreSQL deadlock while purging its tenants, with three vitest runs on one database; I did not trace it. Both files pass without the load (10 of 10).

Deviations: `packages/server/test/network/support.ts` came with T12F, not this track; the task allowed repairing the test. `anotherNetwork` in `harden.test.ts` is now redundant and was left. No line in `docs/DECISIONS.md`, which holds another session's uncommitted change.
Skipped: none.
Rule 14: no search (platform test code).
