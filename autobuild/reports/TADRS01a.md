STATUS: DONE

# TADRS01a: the shared types

## Done when

1. **`PS/shared-types.test.ts`**: `raisingWord` and `raisingProblems`, each sentence once; a toy kit and speaker satisfy the types; assignability is judged by the compiler (`C types`: ok). Besides the toy, every operation of the five merged wires fits `AnyOperation` and `Json` of `@erp/db` fits `Json`, both without a cast.
2. **`PS/imports.test.ts`**: the files that exist (two so far) are clean; 18 forbidden forms, 14 closed sources and an unreadable source are each found when planted; 14 allowed forms are not.
3. **The three speakers**: `pnpm exec tsc -p .tmp/tadrs01a/tsconfig.json` ended with exit 0 over `.tmp/tadrs01a/fit.ts`, which imports the types and quotes the public signatures of the three. It judges the signatures, not the speakers' own code. See `Fits:`.
4. **`C quick PS/ packages/server/test/advertising/transport/importers.test.ts`**: typecheck, lint and check exit 0; 3 test files, 82 tests passed; `tadr-checks quick: ok`.
5. **`C types`, `C free`, `C scope TADRS01a`**: ok, ok, ok (run again after the full verify).
6. **Full verify** (`C start`, `C wait`): exit 0 after 3,075 s; 2,487 test files passed and 34 skipped, 110,580 tests passed and 63 skipped. This step skips none.

Verify: exit 0

Rule 14: nothing generic in this step. `@swc/core`, already installed, reads the syntax tree. No search was made.

Provides:

- `PS/speaker.ts` (types): `Json`, `Heard`, `SayResult`, `Speaker`, `AccountFacts`, `SpeakerLook`, `SpeakerTraits`, as in the brief
- `PS/kit.ts` (types): `AnyOperation`, `SpeakerKit`, `PlantedFault<Kit = SpeakerKit>`, as in the brief
- `P/raising-list.ts`: `RaisingWord`, `RaisingList`, `raisingWord(list, name, value?): RaisingWord | null`, `raisingProblems(list, operations: ReadonlyMap<string, 'read' | 'change'>): string[]`
- `P/by-country.ts` (types): `CountrySpend`, `DaySpend`
- `PS/imports.ts`: `bindingImportProblems(file, text): string[]` (`file` is the path below the repository; one line for each value taken, `<file>: <name> from <source>`), and `PLATFORMS`, the path of `P/`

Fits:

- **Meta.** As it is: `metaSpeaker(look)` takes a `SpeakerLook` and is a `Speaker`; its `Money` equals `AccountFacts`. Optional members to use: `refusalOf` (it exists as `refusalOf(heard, look)`; the kit binds the look) and `received` (today it reads the count out of the text of an error message).
- **LinkedIn.** As it is: `linkedinSpeaker(traits)` is a `Speaker`, although its `Json` is the one of `@erp/db`; `SAME_REQUEST` fits `sameRequest`; `raising` fits `RaisingList`. Optional member in use already: `counted`. It can also give `currency`, because its requests carry one beside an amount. Its own trait `currencyOf` is a function and no `SpeakerTraits` member; the kit fills it from `look.account`.
- **TikTok.** As it is: `createTiktokSpeaker(world)` is a `Speaker` (its `seen()` stays beside it), and a `SpeakerLook` is accepted as its `SpeakerWorld`. The kit adds `byHand: (_, id) => !look.ours(id)`, otherwise nothing counts as made by hand. Optional member to use: `startAt` (the request has `schedule_start_time`; today only the day is given).

Deviations:

- The import rule also refuses an import whose source is not a plain text, and counts an import for its effect alone as a value (`docs/DECISIONS.md`).
- `raisingProblems` gives an operation with entries only for values one sentence, not two (`docs/DECISIONS.md`).
- Limit of the import rule: it reads one file at a time. A value of the door that another module passes on is not seen, nor is `require` under another name.

For the screens: none

Skipped: none
