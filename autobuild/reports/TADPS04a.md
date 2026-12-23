STATUS: DONE

# TADPS04a: the pace, without the function that asks the kernel

`packages/server/src/advertising/pace.ts` has no imports and nothing calls it yet. Its tests are in `packages/server/test/advertising/pace.test.ts`.

## Done when

- **Every `pace.json` case with `"step": "TADPS04a"` passes.** P-03 to P-64 (62 cases) run in `pace.test.ts`; see the test command below.
- **The constants are frozen.** The test "has frozen constants" writes to `PACE` and gets a `TypeError`.
- **The test file passes.** `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/pace.test.ts` gave `Tests 87 passed (87)` and `tadp-checks tests: ok`.
- **Phases and track checks.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended with `verify: ok`. `tadp-checks.mjs scope`, `free` and `frozen` each printed `ok` (255 cases compared with f7136b111).
- **Full run.** `node autobuild/steps/tadp-checks.mjs save TADPS04a`:

Verify: exit 0 in 1409 s (1552 test files)

A first `save` run was killed partway, when the shell that started it was shut down. It left no record. The line above is from the second run, started detached.

Rule 14: one search for the only generic piece, largest-remainder apportionment (no match in `packages/*/src`; `npm search "largest remainder"` showed `largest-remainder-round`, `hare-niemeyer` and `@lp-labs/largest-remainder`). None was used: going by their descriptions they do plain rounding or seat apportionment, without the floors, locked amounts and ties by id this step needs, and the brief allows no import in `pace.ts`. Nothing was copied and no dependency added. The property test imports the existing generator `packages/ads-signals/test/random.ts`.

Provides:
- `PACE: Readonly<{ slowStartDays: 7; slowStartPerMille: 500; raiseGapHours: 48; raisePerMille: 200 }>`
- `interface PaceItem`, `interface PaceInput`, word for word from Q41.1302
- `slowStartUntil(input: PaceInput): string | null`
- `mostAccount(input: PaceInput): number`
- `mostDaily(input: PaceInput, id: string): number`
- `mayRun(input: PaceInput, item: { id: string; dailyMinor: number }): boolean`
- `splitLimits({ totalMinor, accounts: { id, share, floorMinor, lockedMinor }[] }): Record<string, number> | null`
- A wrong input throws `RangeError` with the message `pace: wrong <member>`.
- Left for TADPS05b: `fullDaily`. A one-line comment marks its place. TADPS05b also has to change the text test in `pace.test.ts`, which lists `fullDaily` as missing, counts 8 exports and refuses any import.

Deviations: none from the brief. Choices it left open, each with a line in `docs/DECISIONS.md`:
- `mayRun` treats an id that is not among `items` as a campaign still to be created. `mostDaily` throws for such an id.
- Two items (or two accounts) with one id throw `RangeError`.
- `mayRun` also lets a running campaign run with a lower budget than it has.
- `splitLimits` reads shares from their decimal text. When every open share is 0, the rest stays unused.

Size: about 500 changed lines (205 in `pace.ts`, 290 in the test).

Skipped: none.
