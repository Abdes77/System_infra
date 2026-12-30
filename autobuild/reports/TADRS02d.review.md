# TADRS02d: review

Three problems found and repaired, each with a test that fails without its repair.

1. **Medium: a CSV whose header has a question over two lines had no columns at all.** `csvForm` read one *line* (`to_line: 1`), so a quoted name with a line break gave `columns: []`. A recorded and a said file then had the same empty form, and swapped or missing columns passed. It reads one *record* now (`to: 1`). `PS/check/form.ts`; test "a question over two lines".
2. **Medium: a speaker that always gives the recorded answer could pass at one operation** (the trial the brief asks for). The rule only asked for a value in `given` that differs from the recorded ones. A value that differs in what the wire takes from its input (`kind` of `getObject`) met it, and the first recorded answer was read back as wanted. Now the real wire reads the operation's recorded answers in the place of each `given` entry: at least one entry must not come out of any of them. This is asked only where a recorded value has a text that stands in the answer and not in the input. `PS/check/said.ts` (`isReplayed`, `hasOwnWords`); test "has one that no recorded answer is read as"; one line in `docs/DECISIONS.md`.
3. **Low: a CSV that is cut off ended the whole check with an exception** when its operation had an entry in `lost`, in place of a finding. `PS/check/said.ts` (`placesIn`); test "is looked for in a file that is cut off too".

## Tried

- The recorded answers and errors of all five real wires, Google too (which the builder had not tried), played back through `sayingProblems` with a speaker that only repeats fixtures. There was no false finding on a form, class or outcome that a platform's track cannot settle with `formOf`, `notHeld` or its own `given`. The end-day findings for `Asia/Tokyo` at Meta and TikTok are right, because a recorded answer is no answer for that zone. This ran with an empty `given`, so the new rule of point 2 was not run on real `given` lists, which do not exist yet.
- For point 2, whether the new rule can be met: at every operation it applies to, another text in the answer changes what the wire reads, except three where my automatic swap did not fit (Google `createAd`, Microsoft `downloadReport`, TikTok `manager.readBalance`). From their recorded values I judge that another ad id, another file and another balance meet it there.

## Left as it is

- At an operation whose recorded values all come from the input (`sendResults` where no entry fails), a speaker with one fixed answer is found only when `given` has an entry that fails or a `received`. TikTok's answer may have nothing to vary there, so it is no finding; it stands in the head of `PS/speaker-check.ts`.
- An error said with another status than the one recorded for its code is found only when no recorded error of the platform has that status and form, or when the wire reads it differently. The brief asks for the form of one recorded error, not of that code's.
- The exception for a recorded 5xx that says `not_applied` differs from the brief. It is narrow for changes (the same operation and code), it is in `docs/DECISIONS.md`, and the fixtures of `main` need it. The live checks should confirm those fixtures.
- The step is larger than the 770 lines of the common file, as the builder's report says.

No frozen contract file changed. `autobuild/steps/tadr-checks.mjs` and `autobuild/specs` were not touched. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. `packages/ads-wire-google/test/fields.ts` and `json-body.test.ts` came with the commit before the step (0117c33bd); read, no fault found.

## Commands

- `C quick PS/`: ok, 9 files, 689 tests passed (49 in `PS/saying.test.ts`); typecheck, lint and check exit 0.
- `C types`, `C free`, `C scope TADRS02d`: ok.
- `PS/speaker-check.test.ts` is unchanged, 73 tests passed.
- The full verify was started over the final code with `C start TADRS02d` before this report was written, and **had not ended when it was written**: its result is not known here. By section 3 of `TADR-common.md` the track session waits for it (`C wait TADRS02d`). It was started before and not after this report, because the review's prompt wants the report as the last action; the record counts code only, so the report does not touch it.
