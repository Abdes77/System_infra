STATUS: DONE

## Done when

1. Every fixture of the five wires holds. `pnpm test packages/server/test/advertising/platforms/shared/fixtures.test.ts`: 24 passed. One test for each wire reads all its files; for every build file `build(ctx, input)` is the read request, for every answer and error file `parse` gives the value or every member of the error the file has; each operation of `wire.operations` with a folder has a build file and a second kind. Extras and `manager.*` are run too. `NOT_HELD` is empty.
2. A broken file of each kind (build, answer, error) in a temporary folder is refused with its name: the `a broken file` cases of the same run, with a wrong file name, a folder in neither list and a table entry without folder.
3. Under 5 s for each wire: google 0.35 s at most, the others under 0.15 s.
4. `node autobuild/steps/tadr-checks.mjs quick packages/server/test/advertising/platforms/shared/`: 7 files, 565 tests passed; typecheck, lint, check exit 0. `types`: ok. `free`: ok. `scope TADRS02b`: ok. The full verify is started after this report; the track session reads it.

Rule 14: nothing generic in this step
Provides: `PS/fixtures.ts`: `interface RecordedFixture`; `interface FixtureSource { folder; base; markers?; names?; operations?; leftOut? }`; `readFixtures(source: FixtureSource): RecordedFixture[]`; `FIXTURE_SOURCES: Readonly<Record<BuiltAdsPlatform, FixtureSource>>`.
Counts: google build 231, answer 164, error 107 (502, 32 operations); meta build 97, answer 66, error 60 (223, 31); microsoft build 142, answer 174, error 244 (560, 31); tiktok build 81, answer 92, error 93 (266, 27); linkedin build 59, answer 52, error 40 (151, 28). Left out: `errors`, `leadHook`, `accountOf`, `changes`, root files, Microsoft's `throws*`.
Not held: none
Deviations: two optional members on `FixtureSource` (`operations`, `leftOut`), see DECISIONS; about 820 lines of code and tests, a little over the "about 770".

## For the next step (TADRS02c, TADG2)

- Google needs `markers.$cursor` from the caller (`writeCursor`); without it `readFixtures(FIXTURE_SOURCES.google)` throws with the file's name.
- A Google request's `query` matches by parts (order of fields free, more fields allowed, no other segment); a strict comparison of the body fails.
- A Microsoft error without `message` inside a value or an error stands for our own text: compare without it.
- Google files have no `secrets`; the reader takes the placeholders of the address and the headers.
- `googleAds.accountCapFor` is a factory: its `input` is `{ ids, value }`.
- Extras of Microsoft are named `microsoftTargeting.<name>` and `microsoftCall.<name>`.

For the screens: none

Verify: exit 0
