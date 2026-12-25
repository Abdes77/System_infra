STATUS: DONE

# TADRS01f: the shared types, completed

## Done when

1. **`shared-types.test.ts`**: the toy kit and speaker of TADRS01a stand unchanged and compile. A speaker and a look that use every new member compile and run. `@ts-expect-error` holds for an unknown kind, a wait as text and a field that is null. The 19 kinds are compared word by word and counted as a set. `pnpm test .../shared-types.test.ts`: 23 tests passed; `C types`: ok.
2. **`withContractNames`** (same file): heard, refused and said under the full name while the speaker sees its own; `counted` and `platform` pass; `getObject`, `manager.createAccount` and `constructor`, none in the table, pass; a member the speaker lacks is not added; the double name throws; the given speaker is unchanged.
3. **The three speakers**: `pnpm exec tsc -p .tmp/tadrs01f/tsconfig.json` ended with exit 0 over `.tmp/tadrs01f/fit.ts`, which quotes the public signatures of the three as they stand on the branches today and builds a `makeSpeaker` for each. `pnpm exec tsx .tmp/tadrs01f/list.mts` (LinkedIn's `raising.ts`, the wire of `main` plus the seven extras, 30 operations and 30 entries): `full names []`; with the bare names, 14 problems. See `Fits:`.
4. **`C quick PS/`** (typecheck, lint, check exit 0; 79 tests passed), **`C types`**, **`C free`**, **`C scope TADRS01f`**: ok.
5. **Full verify** (`C start`, `C wait`): exit 0 after 3,073 s; 2,487 test files passed and 34 skipped, 110,602 tests passed and 63 skipped. This step skips none.

The first full run was red in one test outside the track, `packages/records/test/rollup/store-answer.test.ts` (a 5 s time limit), one of the two known ones. As `TADR-common.md` section 3 allows, that file and `packages/records/test/owner/stored-totals.test.ts` were taken from commit `9bd16328a` of `claude/keeper-repairs-2-c` (line in `docs/DECISIONS.md`). The run above is over that code.

Verify: exit 0

Rule 14: nothing generic in this step

Provides:

- `PS/speaker.ts`: `OBJECT_KINDS` (a value, 19 words), `type ObjectKind`; `Heard.objectKinds?: readonly ObjectKind[]`; the failed `SayResult` with `retryAfterMs?: number | null` and `field?: string`; `AccountFacts.spentMinor?: number`; `SpeakerLook.isVideo?(adId): boolean` and `SpeakerLook.clientPages?(managerId): { granted: readonly string[]; asked: readonly string[] } | null`
- `PS/names.ts`: `type ContractNames = Readonly<Record<string, string>>`; `withContractNames(speaker: Speaker, names: ContractNames): Speaker`
- `PS/kit.ts`: no new member; a comment says that `operations` and `sameRequest` use the names of the contract

Fits:

- **Meta.** `metaSpeaker(look)` accepts a `SpeakerLook` and is a `Speaker`; its `say` with `retryAfterMs` and `field` fits `SayResult`. The kit binds the look into `refusalOf` and wraps: `withContractNames({ ...speaker, refusalOf }, names)`. Names: `readDsaDefaults`, `setDsaDefaults`, `readSpendByCountry`, `readAccountCounter` to `metaAds.<name>`; `readPageInstagram`, `createPageInstagram`, `createAdOnInstagram` to `metaInstagram.<name>`; `readPageFields`, `removeLeadField` to `metaLeadSubscription.<name>`. Its manager operations already carry `manager.`. Its `say` blames a field with `string | null`; the shared type has no null there, which only narrows what reaches it. Its look has since gained an optional `subscribedAs`, which `SpeakerLook` lacks: it fits, and the speaker takes its own default.
- **LinkedIn.** `linkedinSpeaker(traits)` is a `Speaker`; `SAME_REQUEST` fits `sameRequest`. The kit fills `currencyOf` from `look.account` and wraps with the seven extras as `linkedinAds.<name>` (`readState`, `setRun`, `setGroupTotal`, `deleteDraft`, `imageState`, `tieConversion`, `pageNames`). `withContractNames` renames what is heard only: `sameRequest` (its `readState` entry) and `raising.ts`, product code, need the full names written by the track.
- **TikTok.** `createTiktokSpeaker(look)` accepts a `SpeakerLook` as its world and is a `Speaker`; the kit adds `byHand: (_, id) => !look.ours(id)`. Its extra `seen()` is not part of what `withContractNames` returns. It can give `objectKinds`, `retryAfterMs` and `field` when it wants to; nothing requires them.

The quoted signatures judge the types, not the speakers' own code.

Shared types changed: only additions, all optional or new (`OBJECT_KINDS`, `ObjectKind`, `Heard.objectKinds`, two members of the failed `SayResult`, `AccountFacts.spentMinor`, two members of `SpeakerLook`, `names.ts`); nothing renamed or removed.

Deviations:

- `withContractNames` returns the members of `Speaker` only, not a speaker's extras (`docs/DECISIONS.md`).
- `SpeakerLook` does not have Meta's `subscribedAs` (`docs/DECISIONS.md`).
- `speaker.ts` now holds one value, `OBJECT_KINDS`, as the brief asks; its head comment no longer says "types only".

For the screens: none

Skipped: none
