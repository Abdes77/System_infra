# Review of the plan of track TAS3

One round, 23 December 2026: three critics who did not write the plan, each finding checked against the code before it was applied. "Settled" is a decision of the track session.

## A. Completeness and architecture

| # | Finding | Result |
| --- | --- | --- |
| A1 | The counter lets refused calls add seconds when calls run at once | applied: S03a, a lock inside the statement before the read; the test reads the stored value. Tried again on PostgreSQL 16: 40 × 110 of 1,800 gave 16 allowed, 1,760 stored, three times |
| A2 | The staff export hands out every kept recording | applied: S05, `export.ts` leaves out the table `voice_recordings` and the bytes; also the `file_objects` lines of that kind, which say who spoke and when |
| A3 | A restore leaves files without a row, for ever | applied: S05, third rule of the sweep; a row without a file is swept at once. The read is held to 90 days, so it stays an index range |
| A4 | A restore switches recording on again | applied: S02 (it belongs to the setting), replay hook that puts `voice.keepRecordings` to off |
| A5 | A lying length: the bound does not hold, "what is left" cannot be added, parts of a second lose the usage | applied: S03a refuses over 50,000 bytes a claimed second and adds `fillDailyKey`; S03b rounds up; S08 proves "allowance plus the recordings in flight at once" |
| A6 | Missing dependencies | applied: S08 on S06, S09 on S06 and S07. The DECISIONS section is made by whichever step finds it missing, so S02 and S06 need no S01 |
| A7 | The front door counts whole requests | applied, settled: S08 only measures and reports it; `front-door.ts` is not touched |
| A8 | No time limit on storing | applied: S05, 4 s for all of it |
| A9 | The request's signal is not passed on | applied: S01, S03b, S04 |
| A10 | Scope `preset` lets staff switch recording on | applied: S02, `scopes: ['tenant']` |
| A11 | A member cannot know before speaking that the sound is kept | applied: S05, `voice.recordingList` answers `keeping`; S10 writes it for the screen |
| A12 | The stand-in rests on `APP_ENV` alone | applied: S01, refused with `VERCEL` or `VERCEL_ENV` set |
| A13 | No code for too many bytes | applied, settled: schema up to 2,010,000 characters, the handler answers `sound_long` |
| A14 | In which forms the marker is searched | applied: S03b, S04, S08 use `formsOf` |

## B. Step design

| # | Finding | Result |
| --- | --- | --- |
| B1 | Counter, as A1; a boolean cannot say what is left | applied with A1 and A5 |
| B2 | `frozen.mjs --reviewed` fails in a shallow clone | applied: the clone is complete now (exit 0 here); S01 and S09 test it first |
| B3 | S07's manifest contradicts itself | applied: the two browser forms lie in `fixtures/speech/browser/` with their own list, outside the figure |
| B4 | 1,500,001 bytes never reach the handler | applied with A13 |
| B5 | `billing-stage/matrix.test.ts` must be edited | applied: owned by S03b, S04 and S05 |
| B6 | Files that collide with TAS8 | applied: `packages/server/src/voice/settings.ts`, texts under `assistant:voice.*`. TAS8's branch declares no settings module; its catalog object `assistant` is joined by the second to land |
| B7 | The condition on `assistant/rules/` is never true | applied: S05 writes the four rows into its report, S10 repeats them for the closing |
| B8 | `Verify: exit 0` passes without a run | applied: the gate reads the log's last line and its age (tried in eleven cases) |
| B9 | S08's gate is weaker than its "Done when" | applied: seven named files and the recorder's, no skip, `--closed`, time |
| B10 | S03 is too big | applied: S03a and S03b |
| B11 | No test seam between S01 and S03 | applied: `setSpeechForTests`, refused outside `APP_ENV=test` |
| B12 | A slow container has no instruction | applied: S09 prunes test tenants first and reports "container too slow" with the seconds |
| B13 | A false sentence about the check in S10 | applied: `owner-docs.mjs` in the gate, `report.mjs` named as not part of it |
| B14 | The size of the first load is measured at the wrong moments | applied another way than moving S06, so that the ids stay in order: S03b has its own limit (320,011), S06 and S09 the whole one (320,211). Of this track only the feature's text and S06's line reach the first load; the contract is not in it |

## C. Model, effort and cost

| # | Finding | Result |
| --- | --- | --- |
| C1 | `verify` inside `accept:run` stops at 1,000 s | applied: S09 runs it outside, the gate checks the log |
| C2 | Retries go to Fable | applied: `models` is `sonnet`, `opus`; `max_attempts` 3 |
| C3 | A review required on Fable is missing | applied, settled: one for the whole track, S08's review, handed over as in TAS9 (`SPEC.md`, "Independent review"; the gate wants the `FABLE_OWED.md` line otherwise) |
| C4 | Counter, as A1 | applied with A1 |
| C5 | Reviewers repeat the full verify; an old log passes | applied: "For the reviewer" in each brief, full verify only after changing product code, which the gate then asks for; expected time named |
| C6 | The acceptance runs twice | applied: the builder once, the gate reads `docs/acceptance/suites.json` and `validate.mjs` |
| C7 | S03 is too large; a Sonnet step for reading sounds before S01 | the split is applied as settled in B10. Not applied: Sonnet and the place before S01. S03a holds the shared counter under concurrency, which section 13 gives to Opus. `SoundType` and the fixture sounds stay in S01, the first step that needs them |
| C8 | S04 and S06 on Sonnet cross packages | applied: both Opus, high |
| C9 | S10's review too cheap | applied: Opus, high |
| C10 | K1 and K4 too often, limits looser than the acceptance | applied: only S02's gate runs K4 (340 s); K1 240 s; the self-test 60 s as its own check; no isolation files beside K1 in S05 |
| C11 | 120 s for the voice tests | applied: at most 20 s, checked in S08's gate; long rounds behind `ERP_VOICE_FUZZ` |
| C12 | The vendor's pages are read twice | applied: the table is given; only MP4 is open |
| C13 | The shared block is too long and widens rule 14 | applied: three points; rule 14 only in S06 and S07, "already chosen" in S03a |
| C14 | Dependencies and a fixed base commit | applied: as A6; `git merge-base HEAD origin/main` |

## What remains

- **The ladder** (C2): `autobuild/COORDINATION.md` section 13 sends a step that failed once to Opus at high. `ab.mjs` gives a Sonnet step a second try on Sonnet at high first and Opus at high on the third. A track may not edit `ab.mjs`; it concerns S07, S09 and S10 only.
- `ab.mjs validate`: 0 errors, one warning, "the last step should be kind accept": the documents come last, as the assignment asks.
- K1 has little room: 218.8 s of 240 s before this track adds a table, four procedures and a job. S02 and S05 write its seconds down.
- TAS3S08 was reviewed on Fable at high on 24 December 2026 (chain E; weekly usage 0.04 at the start). `models` and its `review` are back on Opus, so no later step reaches Fable.
