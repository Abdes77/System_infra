# TSI0S04 · The draw and choosing

## Outcome

`drawOpen` says whether a new case unit may be drawn, `choose` says which version a run uses. Both are the last line before a customer: a returned, refused or unreadable version is never answered, a candidate never runs while it is frozen or nobody watches it, and a unit of either side counts only when the other side could have been drawn as well.

## Read

- packages/automations/src/contract.ts (`VersionRow` to `ChooseInput`), `src/choose.ts`, `src/content.ts` (`checkContent`, built in S03)
- docs/design/part-44.md lines 301 to 311 (when the draw is open), 332, 388 to 433 (sections 5.6 to 5.8)
- packages/automations/test/cases: `load.ts`, `starts.json` (`states`), `choose.json`, `choose.run.test.ts`

## Owns

- packages/automations: `src/choose.ts`, `test/choose.test.ts`

## Do not change

- packages/automations/test/cases (the specification of this step), `src/contract.ts`, `src/index.ts`, every other file of `src` and `test`. When cases contradict the design: build everything else first, run every check, and then report **all** wrong cases at once, `STATUS: BLOCKED` and for each a line `Case wrong: <id>, <clause>, <why>`; never edit one.

## Rules

**Q44.105, the draw.** "`drawOpen(state, input)` is the one question of design 5.4: in stage 1 to 3 true when the tenant takes part, not `freeze`, not `base`, not `full`, the version in use is not from code with another hash than `baseSha256` (unless `baseSha256` is in `returnedBases`), `state.now < watchedUntil`, the candidate in state `trial` and its `limitsRev` equal to the current one; in stage 4 true when the tenant takes part, not `base`, and `state.now < watchedUntil + 45 minutes` (60 in all). … `Choice.counted` says that the unit has an arm **and** runs that arm's version; only then does a failure or touch count for the split."

The conditions, by name:
- **fits**: `inUse` is there; in stage 1 to 3 its `number` is that of `against`, in stage 4 that of `candidate`; neither `against` nor `inUse` is `refused` or `returned` (plan P5).
- **sameCode**: not (`inUse.origin` is `code` and `inUse.sha256` is not `baseSha256` and `baseSha256` is not in `returnedBases`). In every stage (P6).
- **placed**: not (`trial.tenants` is set and `trial.place` is null) (P7).
- **heard**: stage 1 to 3 `now < watchedUntil`; stage 4 `now < watchedUntil + 45 min`. Times through `Date.parse`; a time that cannot be read is not heard (P11).
- **gives** in stage 1 to 3: takesPart, not `freeze`, not `base`, fits, sameCode, placed, heard, `candidate.state === 'trial'`, `candidate.limitsRev === input.limitsRev`. In stage 4: takesPart, not `base`, fits, sameCode, placed, heard. `freeze` and `full` do not matter in stage 4.
- `drawOpen` = there is a state and a trial, **gives**, and in stage 1 to 3 not `full`.

**Q44.105, choosing**, in this order; the first that fits decides. All times are compared with `state.now`. **Own base** below means `{ number: 0, content: def.base }`.

1. `state` null and nothing remembered: own base, `base`. The switch `base` true, in `state` or, when that is null, in `remembered`: own base, `base`. `state` null otherwise: `remembered.inUse` with `in_use` (never its candidate), steps 5 and 6 applied, where step 6 goes to the own base, `unreadable`, and not to the remembered previous version (P10). Never counted.
2. A trial in stage 1 to 3 that **fits**: arm `new` and **gives** (so also when `full`): the candidate, `candidate`. Every other unit: `against`; `why` is `watch_silent` when the arm is `new` and **heard** is the only condition that fails, else `old_in_trial` (P9).
3. A trial in stage 4 that **fits**: **heard**: arm `old` gives `against`, `old_in_trial`; everything else the version in use, `in_use`. Not heard: `against` for all, `watch_silent`.
4. No trial, or one that does not fit: the version in use, `in_use`; there is none: own base, `base`.
5. The version chosen is the version in use (in stage 1 to 3 that is `against`) and **sameCode** is false: own base, `base`.
6. The version chosen is `refused` or `returned`, has another `format` than `def.format`, or its content does not pass `checkContent`: `state.previous`, `previous`; that too, or there is none: own base, `unreadable`.

"A version in state `refused` or `returned` is never answered, wherever it appears in `state`; the process's own base is the last resort, also when it was returned and the process cannot know."

`content` is what `checkContent` returned. **`counted`**: `state` is not null, the arm is not null, the trial **fits** and **gives**, **both** `candidate` and `against` can be read by this process (step 6's test, P29), and the version answered has the `number` of the arm's version (`new`: `candidate`, `old`: `against`). So while the new version is not given out, the old side is not counted either (P8), and a process that cannot read one of the two counts neither; a cap that is reached does not stop the counting of units drawn before.

`drawOpen` has no definition and cannot see that a version is unreadable: the comment above it tells the caller not to draw then, which it learns from `choose(def, state, { …input, arm: 'new' }).counted`.

Write `gives` once and use it in both functions. No condition is written twice.

## Done when

- `node autobuild/steps/tsi0-checks.mjs tests cases/choose.run choose cases/define.run cases/content.run cases/limits.run define content limits pure surface` passes (one vitest run of `packages/automations/test/<name>.test.ts`); every case unchanged
- `test/choose.test.ts` holds, with `fast-check` (seed fixed) over random states, also states that do not fit together, at least 20,000 runs in all, each `it` about 1 s at most alone: the answer always passes `checkContent` with the definition's format; it is never the content of a `refused` or `returned` row (unless that is the own base with number 0); a candidate of stage 1 to 3 is never answered while frozen, silent, on another revision, or for a tenant that does not take part; `counted` is never true for one arm in a state where it is not true for the other, unreadable versions included; `drawOpen` true means that `choose` gives an arm `new` the candidate when it can be read; the arguments are not changed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` is not run in this step. This step has no review of its own: the Fable review of S06 reads it with the rest of `src`.

## Out of scope

- Drawing the arm (SQL, TSI1), whether a remembered state is younger than 5 minutes (the caller), returning and going on (S06).
