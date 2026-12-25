# TIMPV1S06b · The kit takes an object whose fields never change

## Outcome

Track TIMPVG (Google Sheets and Contacts) builds on this branch. The kit's case `same-columns` demands that
the field list of **every** object of a fake grows by one after a change. A vendor object with a fixed field
list (Google Contacts) cannot pass that honestly. The kit gets a way to say so, with a reason. No case is
skipped, and nothing changes for an object that does not say it.

## Read

- packages/server/test/intake/sources/kit.ts: `FakeObject`, `FakeWorld.addField`, the case `same-columns`,
  `sourceCases` (how a case returns a note), and how other optional members of the fake are checked
- packages/server/test/intake/sources/kit.test.ts (the describe `kit harness`), breakers.ts (how a made-up
  source is changed and `runCase` is expected to fail), fakes/sample.ts

## Owns

- packages/server/test/intake/sources/kit.ts, kit.test.ts, breakers.ts (additions only)
- docs/DECISIONS.md: one `- TIMPV1S06b:` line in the track's section

## Do not change

cases.ts (frozen since S03), every file under packages/server/src, the fakes `sample.ts` and `pipedrive.ts`.

## Build

1. `FakeObject.fixedFields?: string`: why this vendor's field list for the object can never change. An empty or
   blank reason makes the case fail with its own words (`fixedFields` is a reason, not a switch).
2. `same-columns`, for an object **with** the member: the whole read still runs with a change after page 1
   (the kit still calls `addField`; the fake of such a vendor may answer with nothing new), the columns of every
   page are still compared with those of `fields`, and the read must still be whole. Then `fields` is asked
   again and must be the same list, compared by key, column, label and type in order, not by length alone. The
   reason is shown in the case's note, with the object's key.
3. For an object **without** the member the code path is what it is today: the list must have grown by one.
4. Proof in `kit.test.ts`, inside the describe `kit harness`, each title holding the word `fixedFields`:
   - a made-up source whose object is fixed and declares it: passes, and the note holds the reason;
   - one that declares `fixedFields` while its list does grow: the case fails, and the test checks the kit's words;
   - one that declares it while a field only changes its label or place, same length: fails;
   - a blank reason: fails;
   - an object without the member whose list does not grow: still fails.
   Build them from the sample's fake and source by changing a copy; do not edit sample.ts.

## Done when

- the five tests above pass, and every older test of kit.test.ts, pipedrive.test.ts and run.test.ts passes unchanged
- `git diff` shows no test removed or loosened, and cases.ts untouched
- the kit type-checks (command in the plan); the three `node tools/verify.mjs --only` phases exit 0
- the report says `No full verify: only test files under packages/server/test/intake/sources changed.` The next
  full run is S08's.

## Out of scope

`readError` and the runner (a vendor's 403 for overuse seen as `not_allowed` is TIMPVH's, design 6.5).
