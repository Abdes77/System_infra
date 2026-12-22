# TIMPFBS02: review

One problem found and fixed; nothing else needed a change. No frozen contract file changed.

## Found and changed
1. **Medium (honest tests): three missing checks of `fetchLink` passed the frozen cases.** With the scheme check, the user-name check or the exact host comparison (`endsWith` instead of `===`) taken out of a trial `fetchLink`, cases 62, 78 and 80 stayed green, because the gate behind it refuses the same addresses with the same answer and 0 lookups. The step's report named two of the three and left them to the reviewer of TIMPFBS05. Design 4.2 puts these checks in `fetchLink`, before the gate is called.
   Changed in `packages/server/test/isolation/kept-files.test.ts`: the test gate also counts the calls it is given, and `expectNothingAsked` asks for 0 of them. The gate's own checks are unchanged, no assertion was loosened, and no test was added or removed (197). All three faults are now caught by case 62. So TIMPFBS05 must refuse every address of its steps 1 to 4 before it calls `egress().request`, as its brief already says.

## Checked
- **Can the cases go green?** I wrote a trial implementation of `keep.ts`, `attach.ts` and `fetch-link.ts` from the design and the briefs of TIMPFBS03 to 05 (removed again; the four files are the committed stubs). All 197 tests passed with it, also with the changed test, and in three runs started under heavy processor load (the 400 ms time limits held).
- **Do they catch faults?** 61 single faults were planted in it, one at a time, against the committed test: 54 caught, 7 not. Three are the ones above. The other four make no difference that a row or a call can show: size compared without effect while the hash is compared (`keepBytes`, `scanKept`), the policy host taken from the address after it was compared equal, and `detached_at` ignored by `releaseForAttach` (a detached file keeps its `record_id`, `packages/records/src/store/attachments.ts`). After the change only those three faults and the faultless version were run again.
- Every row of the brief's table against its tests, the controls between the workspaces, the four signatures against design 4.2, `world.ts`, `types.ts` and the line in `docs/DECISIONS.md`. The two deviations of the report are sound.
- No copied file, so no row for `THIRD_PARTY.md`.

## For later steps
- TIMPFBS05: no case fetches an allowed address with `%2F` in its **query**, which signed storage links have. The design forbids it in the path only; `fetch-link.test.ts` should have one such address that is `ok`.

## Commands, after the change and with the stubs in place
- `node autobuild/steps/timpfb-checks.mjs cases red 60 61a 61b 62 63 75 76 77a 77b 78 79 80`: `(197 tests): ok`, exit 0.
- `node autobuild/steps/timpfb-checks.mjs neighbours`: 52 files, 2516 tests passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timpfb-checks.mjs scope`: `scope: ok`, exit 0.
- The full verify was not run: the brief forbids it in this step, for the reviewer too.
