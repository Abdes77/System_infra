STATUS: DONE

# TADRS02a: pure pieces, `live.json` and the capacity limit

New: `P/live-file.ts`, `P/facts-rule.ts`, `CAP/defaults.ts`, `CAP/limit.ts`, and the tests `PS/live-file.test.ts`, `PS/facts-rule.test.ts`, `CT/limit.test.ts`. Nothing else calls them yet. The earlier attempt had left none of these files in the tree, so all were written now.

## Done when

1. `PS/live-file.test.ts`: every case of `live-file.json`; no error text holds a value of the file (checked for each refused case); `LiveFile` is frozen, its points and money too. `C quick PS/ CT/`: 62 tests passed.
2. `CT/limit.test.ts`: every case of `limit.json`; 1,000 generated values (fast-check, seed 4122): no throw, always a whole number from 0. Same run: 73 tests passed.
3. `PS/facts-rule.test.ts`: every row of `claim.json` that is a change; every kind of `ChangeAction` has a row (a `Record` over the type from `packages/ads/src/index.ts`), `set_account_cap` alone is left to TADRS02g and nothing is asserted about it; the planted faults (null read as `lowers`, `neither` read as `lowers`, a pause held) are each found by the rows. Same run: 66 tests passed.
4. The frozen cases are untouched: `git status` shows no file below `cases-facts/` or `capacity/cases/`.
5. `C quick packages/server/test/advertising/platforms/shared/ packages/server/test/advertising/capacity/`: typecheck, lint, check exit 0; 8 test files, 661 tests passed. `C types`: ok. `C free`: ok. `C scope TADRS02a`: ok. The full verify is started after this report; the track session reads its result and adds the line for it.

Rule 14: nothing generic in this step

Provides:

- `P/facts-rule.ts`: `type SpendWord = 'lowers' | 'raises' | 'neither' | null`; `heldByFacts(action: { kind: string; status?: string }, effect: SpendWord): boolean`
- `P/live-file.ts`: `type PointState`; `interface LiveFile`; `type LiveCheck = 'never' | 'passed' | 'live_check_old' | 'differs'`; `readLive(value: unknown): LiveFile` (throws `live.json: <member>: is not what it may be`; `file` when the value is no object); `mayRegister(live, { local }): boolean`; `factsHold(live, wireVersion): boolean`; `liveCheckOf(live, wireVersion): { liveCheck: LiveCheck; openPoints: string[] }`
- `CAP/defaults.ts`: `interface CapacityNumbers`; `CAPACITY_DEFAULTS` (frozen)
- `CAP/limit.ts`: `interface CapacitySetting extends CapacityNumbers { on; passes }`; `capacitySchema: z.ZodType`; `capacityOf(platform, stored: unknown): { setting: CapacitySetting; broken: string[] }`; `accountLimit(setting: CapacityNumbers): number`

Deviations:

- `liveCheckOf` reads `never`, not `passed`, for a check that ran and never passed (`everPassed` false, no point differs, the wire's version). The brief's three rules leave this open, and no case holds it (`docs/DECISIONS.md`).
- A member whose name is no plain word is not repeated: the error of `readLive` says `a further member`, `broken` says `<platform>.?`. So an id or a token used as a name reaches no log (`docs/DECISIONS.md`).
- `capacityOf`: `stored` undefined means nothing is stored; a stored `null` is broken. A caller without a row passes undefined, not null.
- A key of a platform that does not exist at the top of the stored value is refused by `capacitySchema` and not named by `capacityOf`.

For the screens: none. TADRS05b and TADRS11a build the readings that staff screens would call on these pure functions.

Skipped: none

Verify: exit 0
