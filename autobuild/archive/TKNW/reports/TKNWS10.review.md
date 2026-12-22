# TKNWS10 review · Hardening: the attack cases

Reviewed the diff d399435..79821db: the new K1 suite `packages/server/test/isolation/knowledge.test.ts` (14 `TKNW attack` cases), the `isHidden` repair in `packages/knowledge/src/html.ts` with its unit test, and the `THIRD_PARTY.md` and `docs/DECISIONS.md` lines. No frozen contract file changed. No source file under `packages/server/src/knowledge/**` or `procedures/knowledge.ts` changed, so no `autobuild/FABLE_OWED.md` row is due. There is no duplicate of code on main: the suite relies on the gate (`createTestEgress`, `setEgressForTests`) and adds no address or redirect check of its own.

## Problems found

1. **Case 14 did not prove the feature key for `sources.crawl` (medium, honest tests).**
   - The case called `knowledge.sources.crawl` in D, which lacks `knowledge.crawl`, with A's source id. That id is unknown in D, so the answer is `NOT_FOUND` with or without the feature, and the assertion proved nothing about the gate.
   - **Changed:** D now holds a source of its own, written as the migrator. The case crawls that source, expects 404, and checks that D's source status and version and D's crawl jobs are unchanged. The crawl with A's id is kept as an extra check.
   - **Proof:** I granted `knowledge.crawl` to D temporarily. The case then failed with "knowledge.sources.crawl: expected 200 to be 404". After restoring the grant it passes.
2. **A negative `opacity` still hid text that reached the extraction prompt (low, correctness).**
   - CSS clamps `opacity:-1` to zero, so the text is invisible, but the step's new `ZERO_OPACITY` did not match it. `+0` did not match either.
   - **Changed:** `packages/knowledge/src/html.ts` now treats a negative or `+0` opacity, and a `+0` font size, as hidden.
   - **Tests:** I added three forms to the unit test in `packages/knowledge/test/html.test.ts`. That test fails on the step's `html.ts` ("expected 'hidden seven…' not to contain 'hidden'") and passes now. Case 7 of the suite also gets an `opacity: -1` hidden form.
   - **Records:** a line in `docs/DECISIONS.md`, and the `THIRD_PARTY.md` row of `html.ts` updated.
3. **The same hidden-text defect exists outside the track (medium, not repaired here).**
   - `packages/server/src/inbox/email/body/html.ts` `isHidden` has the old checks: `opacity:0;` or `opacity:0` at the end of the style, and a prefix match on `font-size:0`.
   - So `opacity: 0 !important`, `opacity: 0.0` or a negative opacity keep hidden email text in the body that the AI reply reads, and visible `font-size:0.9em` text is dropped.
   - The builder reported "nothing outside the track". I added the row to `autobuild/FINDINGS.md` as the brief's rule requires.

## Checked without change

- **Each case attacks what its title says.** Case 10 seeds B's and C's sources as `queued`, so a run that found them would crawl them. Case 12 uses B's ids and a stale version, so a missing tenant guard shows as 409 or 200, not 404. Case 13 sets the limit to the calls already made. Case 4 counts the trap server's connections.
- **Spot-checked two guards by removing them and restoring them** (`cmp` with a backup):
  - `crawl.ts` `readPage`, `if (!checked.ok) return { state: 'off_site' };`: cases 5 and 10 failed.
  - `sources.ts` `addSource`, `if (!checked.ok) refuseUrl(checked.code);`: cases 1 to 4 failed, then the rest of the file failed after them.
- No earlier test was weakened. The only change to an existing test file is an added case in `html.test.ts`.
- The `html.ts` repair is minimal, and its regexes have no backtracking risk: they are anchored to `;` or the edges, with small groups.

## Commands run after the changes

- `pnpm test packages/server/test/isolation/knowledge.test.ts packages/server/test/knowledge packages/knowledge`: 15 files, 167 tests passed.
- `grep -c "it('TKNW attack"` gives 14.
- `node tools/checks/egress-only.mjs`: ok.
- `pnpm verify`: exit 0 (`verify: ok in 785.9 s`). It ran in the background.
- `pnpm kpi:k1 --gate`: "K1: 0 leaks (1560 cases, 0 failed …)", exit 0.
- `pnpm kpi:k2 --gate` was not re-run. The changes touch no permission or procedure code (a test file and `html.ts` only), and the builder's run passed.
