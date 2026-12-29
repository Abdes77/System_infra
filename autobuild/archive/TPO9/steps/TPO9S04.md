# TPO9S04: States, and time

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S04` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

One pure table says how a target may move, a post's state follows from its targets, so that the two never disagree, and one file knows instants.

## Read

- `docs/design/part-58.md` lines 174 to 195 (section 5)
- `packages/posts/src/states.ts`, `src/index.ts`, `test/pure.test.ts`

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S04: `.

## The table of targets (`src/target.ts`)

Everything not here is `null`, for unknown names too. "Drawing": design 5 shows it.

| Move | From | To | When | Rests on |
| --- | --- | --- | --- | --- |
| `prepare` | waiting | preparing | the job begins | drawing |
| `send` | preparing | sending | written down before the call | drawing |
| `published` | sending | published | the answer says so | drawing |
| `refused` | preparing, sending; **unsure** | refused | the network says no, or a look finds that it did | drawing; TPO11 and TPO12: `PUBLISH_FAILED`, `REJECTED` |
| `not_sent` | sending; **preparing**, **unsure** | waiting | nothing was done | drawing; 6 "A retry without looking"; from `unsure` only for `draft_gone`: 6, "a lost first step … is made anew" |
| `lost` | sending | unsure | see the next table | drawing |
| `found` | unsure; **given_up** | published | a look or a person found it | drawing; 6 "Removing": what was given up from `unsure` is still looked for |
| `again` | unsure | waiting | a person: send it again | drawing |
| `ask` | waiting | needs_yes | | drawing |
| `release` | needs_yes, held | waiting | a person released it, or the reason is gone | drawing |
| `hold` | waiting; **preparing**, **needs_yes** | held | the gate, the stop, lost access, too late | drawing; 7.7 "every automatic target not yet `sending` becomes `held`", 7.3 "Planned targets are `held`" |
| `lapse` | needs_yes | lapsed | 72 hours | drawing |
| `renew` | **lapsed**, **refused** | waiting | planned or released anew; nothing of it was ever public | 5 "can only be planned anew" |
| `give_up` | held, unsure; **waiting**, **needs_yes**, **preparing** | given_up | | drawing; 6 "Removing": given up at once |
| `remove` | published; **remove_failed** | removing | | drawing; 6 "It repeats without harm" |
| `removed` | removing | removed | also "not found" | drawing |
| `not_removed` | removing | remove_failed | | drawing |

31 arrows of 221 pairs (13 states, 17 moves); the twelve in bold are not in the drawing. What the reviewer checks:

- **`unsure` never becomes `held`**: a held target is given up without a look, and this one may stand on the channel. When the gate says no it stays `unsure`.
- **A repeat by the machine (second step again, same key again) is no move**: the target stays `unsure` while the call runs, only the attempt is written down first. Back in `sending`, a 429 or a "no" to the second call would hide that the first one may have gone through, and `renew` could then double it. *Published* is `found`; any other answer to a repeat changes nothing.
- After `again` or `give_up` the caller still knows by its attempts that something was sent; a removal looks for it whatever the state is.

### What an answer means for a target (lines for TPO2 in `docs/DECISIONS.md`, no code here)

| Answer | `preparing` | `sending` | `unsure`, a look | `removing` |
| --- | --- | --- | --- | --- |
| success | goes on | `published`; *accepted* `lost` | `published`: `found`; one fitting candidate that is `public`: `found`; end of the list after `isPublic`: `found` without an id | `removed` |
| `refused` | `refused` | `refused` | state `refused`: `refused` | `not_removed` |
| `later`, or never left us | `not_sent` | `not_sent` | no move | no move, tried again |
| `sign_in` | `hold` | `not_sent`, then `hold` | no move | no move, tried again |
| `not_found` | the draft is gone: begin anew | `not_sent`, the draft is dropped | no move | `removed` |
| `unclear`, no answer | the step again | `lost`, also a claim older than 120 s | no move | no move, tried again |
| `draft_gone`; `not_public`; `not_yet` | | | `not_sent`; the second step again, no move; no move | |

## The state of a post

`postState(targets, when: 'now' | 'later' = 'now')`; the first line that fits:

1. no target: `draft`
2. any `removing`: `removing`
3. any `preparing`, `sending`, `unsure`: `sending`
4. any `removed` or `remove_failed`: `removed` when none is `published`, `remove_failed`, `waiting`, `needs_yes` or `held`; else `partly_removed`
5. any `published`: all of them: `published`; one `waiting`: `sending`; else `partly`
6. any `waiting` or `needs_yes`: `planned` for `later`, `ready` for `now`
7. any `held`: `held`
8. else `failed`

## Interfaces

- `src/target.ts`: `nextTarget(from, move)`, `postState(targets, when?)`, `NEEDS_YES_HOURS` (`late` 24, `lapsed` 72), `needsYesMark(since: string, now: string): 'open' | 'late' | 'lapsed'`; exactly 24 hours is `late`, exactly 72 `lapsed`.
- `src/time.ts`, the only file with `Date`, not exported by the entry; TPO9S06, S07 and S08 use it: `msOf(text: string): number` takes UTC text `YYYY-MM-DDTHH:MM:SS[.mmm]Z` of a real instant and throws a TypeError for anything else; `instantOf(ms: number): string` gives the form with milliseconds; `isDay(text: string): boolean` for a real `YYYY-MM-DD`.
- `docs/DECISIONS.md`: the twelve arrows with their reason, the second table (one line per column), the order of `postState`.

## Done when

- `test/target.test.ts` has all 221 pairs against a table written out by hand in the test (not made from the code); by search: every state can be reached from `waiting`, and from every state one of `published`, `removed`, `refused`, `lapsed`, `given_up`; no single arrow leads from `unsure` to `held`, `lapsed` or `sending`, and to `waiting` only `again` and `not_sent`.
- `postState` for all groups of 1 to 4 states: the same for every order, never undefined; a written case for each of the eight lines and each of the eleven answers.
- `test/time.test.ts`: leap days, 24:00, offsets, missing `Z`, half texts, no text; `instantOf(msOf(x))` is `x`.
- The gate's commands exit 0.

## Out of scope

Who may make a move, clocks, the six hours of `too_late` (TPO2, TPO4).
