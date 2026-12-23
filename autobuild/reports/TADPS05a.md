STATUS: DONE

# TADPS05a: what runs, what ran, and the verdict, as pure functions

New: `pace-state.ts`, `pace-sums.ts` and `pace-verdict.ts` in `packages/server/src/advertising/policies/`, with their tests. Nothing calls them yet. `pace.ts` and the cases are unchanged.

Verify: exit 0 in 1531 s (1556 test files)

## Done when

- **Every case passes.** 35 of `pace-state.json`, 33 of `pace-sums.json`, 100 of `pace-verdict.json`, 23 of `pace-launch.json`. No case is disputed. The attacks A-1 to A-9 run too.
- **The property holds** over 2,000 generated histories of 20 days (four parts of 500, 1.4 to 1.7 s each). A one-off run over 20,000 other seeds also passed. **The four planted faults are found**: "swap not counted", "start forgotten" and "in flight noted" by the sum, "gap by days" by "raised twice".
- **Equal questions in another order give equal bytes**: all verdict and launch cases, and every question of 200 histories. Two sums of one instant keep their order in these tests, because the later one is in force (PM-12).
- **The step's tests**: `tadp-checks.mjs tests` on the four files gave `Tests 362 passed (362)`, `tadp-checks tests: ok`.
- **Phases and track checks**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0. `tadp-checks.mjs scope`, `free`, `frozen` (495 cases compared with 88a5d2d31) and `attacks --step TADPS05a` (9 asked for) each print `ok`.
- **Full run, last**: `node autobuild/steps/tadp-checks.mjs save TADPS05a`, the `Verify:` line above.

Beyond the brief, a test over 3,000 generated launches: a launch that passes also passes in `judgePace` change by change, and so do the largest budgets a refusal names.

## For the reviewer and for TADPS05b

1. **The instant of a noted sum needs a rule in `noteSum` (TADPS05b).** My first histories broke the property when every sum was noted at the confirmed change's own `sent_at`. A start was sent; a raise of the same campaign was sent and applied while the start's end was unknown; then the start was confirmed. The sum with the raise was noted at the start's `sent_at`: 36 where 30 ran, and an end day moved in between can do the same with a whole campaign. The histories now note at the latest `sent_at` of all applied changes of that campaign. The pure functions cannot enforce this, because the caller passes the instant. It is in `docs/DECISIONS.md`.
2. **The property is checked a little looser after a gap.** A small start that ends a gap can still be in flight while a later sum is noted. "Never before the last entry" then places it at that later sum, and the level before the gap holds up to 48 hours longer. For that case only, the test accepts 1.2 times the level before the gap, never above the half. With the strict reading 4 of the first 2,000 seeds reported a break; at least one of those was the fault of point 1 instead. This follows from Q41.1306 and PM-17; please judge whether it is acceptable.
3. **A start can be refused where a wait would do.** "Would fit later" is asked with what is in flight at the higher amount, as section 2 of the types says. A start that fits only later, and only if something in flight fails, is refused.

Rule 14: nothing here is generic (the pace's own rules over our own types), so no search was made. Nothing was copied and no dependency added. The histories use the existing generator `packages/ads-signals/test/random.ts`.

Provides:
- `pace-state.ts`: `paceState(rows: PaceRows): PaceState`; types `PaceCampaign`, `PaceChange`, `PaceRows`, `PaceState`.
- `pace-sums.ts`: `sumAgo(entries, now): { sumAgoMinor; idle }`, `withSum(entries, next, now): SumEntry[]`, `paceAt(input, entries, at): PaceInput`; also `GAP_MS` (48 hours), `instant(text, member): number`, `iso(at): string`.
- `pace-verdict.ts`: `judgePace(q: PaceQuestion): PaceAnswer`, `judgeLaunch(input: LaunchPace): PaceTooLarge | null`, and those types.
- A wrong input throws `RangeError` `pace: wrong <member>`, never with the value. Basis `policy` without `rule` throws, and so does a raise of a campaign that is not among the items.

Deviations:
- `known` is also false while something is in flight for a campaign that is not listed; its doc comment says so.
- The return type of `paceState` has a name, `PaceState`, and `pace-sums.ts` exports three small helpers that the other two files use.
- "The gap counted by days" was read as the 48 hours between two raises counted in calendar days.
- In the histories, one member of a campaign (state, budget or end day) has at most one change in flight. Safety pauses are covered by the cases and A-8, not by the histories.
- The other choices are in `docs/DECISIONS.md`, lines `TADPS05a`.

Size: about 1,360 lines (457 source, 898 tests), above the aim of 770; the histories and the attacks are most of it.

Skipped: none.
