STATUS: DONE

TADRS02f, the speaker's check: a mistake at every member. The full verify is started after this report; its line is added by the track session (TADR-common section 3).

## Done when

- `blind-spots.test.ts`, the toy passes with mistakes tried at each operation and error: `pnpm exec vitest run packages/server/test/advertising/platforms/shared/blind-spots.test.ts --disableConsoleIntercept`: 8 tests passed, "170 mistakes tried, 445 a second".
- Planted, each found: in the same file, under `each planted gap is found` (see `Planted:`).
- Tests of TADRS02c and 02d unchanged: `node autobuild/steps/tadr-checks.mjs quick packages/server/test/advertising/platforms/shared/`: 10 files, 697 tests passed; typecheck, lint and check exit 0. None of their files was edited.
- Ends in under 5 s: the file takes 2.1 s with import.
- `tadr-checks.mjs types`: ok. `free`: ok. `scope TADRS02f`: ok.
- Full verify: started after this report.

Rule 14: nothing generic in this step (CSV and ZIP through `csv-parse` and `fflate`, already installed; nothing copied).

Provides:
- `interface BlindSpotSubject extends SayingSubject { unread: Readonly<Record<string, readonly { path: string; reason: string }[]>> }`
- `blindSpots(subject: BlindSpotSubject): string[]`
- `blindSpotReport(subject: BlindSpotSubject): { problems: string[]; tried: ReadonlyMap<string, number> }`: `tried` by operation, and by `<operation> error <code>`
- `subjectOf<Subject extends SayingSubject>(subject: Subject, operations: readonly string[]): Subject`: the subject with these operations alone
- `toyBlindSpots(): BlindSpotSubject` in `toy/kit.ts`
- Paths of `unread`: `request.<place>`, `answer.<place>`, `error.<code>.<member>`; places are `body.a[].b`, `query.a`, `path.1`, `header.a`, and `body.<column>` for a CSV (packed or not). An entry covers every mistake at its path; it is needless when all of them are noticed.

Planted:
- a fixture's amount set to 0 (`readFigures`): found, the finding names `[].spendMinor`
- the second page taken out of `given` and out of the recorded answer that holds one (`listAccounts`): found, names `nextCursor`
- an error whose wait nobody compares (`createAdGroup` without its `errors` entry for TOO_MANY_CALLS): found, `TOO_MANY_CALLS.retryAfterMs`
- a needless `unread` entry, one that fits no member and one without a reason: each found
- an operation without any probe (`toyAds.extra`): found
- besides: a member nobody reads and nobody listed (`answer.body.currency`): named exactly

Seconds: the toy 445 mistakes a second (170 mistakes, 7 operations, 33 fixtures). The time of one mistake grows with the fixtures of its operation: with the toy's fixtures copied, about 170 a second at 165 fixtures (about 24 for each operation) and about 48 a second at 660 fixtures (about 95 for each). A binding with 700 fixtures over 30 or more operations is near the first figure: 2,000 mistakes in about 12 s, so its test needs a time limit of its own or a split by operation (`subjectOf`). This is an estimate from the toy, not measured on a binding.

What the toy showed: two members of its answers that nothing reads (`getObject` and `toyAds.extra`, `answer.body.currency`); both are listed in `toyBlindSpots` with their reason.

Limits, besides the two named in the head of `blind-spots.ts`: a body that is neither JSON, a form nor CSV (bytes, multipart) is not spoiled; a member of a value that no recorded answer and no `given` entry ever has cannot be known.

Deviations:
- `check/request.ts`: `parsed`, `rawJSON` and `isRawJSON` are exported (no repair, no change of behaviour), so that long ids stay whole without a second copy of the reader.
- A mistake in an answer is put into the speaker's text as the wire gets it, not into what `sayingProblems` compares as the speaker's form; otherwise every renamed member would be "noticed" by the form alone and `unread` would mean nothing.
- The number of mistakes is returned by `blindSpotReport`; `blindSpots` has the settled signature.
- Choices are in `docs/DECISIONS.md` (two lines, TADRS02f).

Shared types changed: none (only additions).

For the screens: none

Full run 1 was red in two tests outside the track that went over their 5 s (TADR-02f-1 and TADR-02f-2 of `autobuild/FINDINGS.md`); both pass alone, and the track session started the run again.

Full run 2 was red in one test outside the track (TADR-02f-3), whose repair is already in `main` (d460ba0d3); the track session took it and started the run again.

Verify: exit 0
