STATUS: DONE

Verify: github

Attempt 2. The code and tests of attempt 1 were read again against the brief and kept unchanged. What failed was the gate:
a whole local `pnpm verify` of attempt 1 had ended red, and the report lacked its line. The brief now leaves the whole run to GitHub
(board order 1031), so none was started here. The eight red tests of that run are under "For the chain session:".

## Done when

1. `pnpm test packages/server/test/intake/setup-wishes.test.ts packages/server/test/intake/template-setup.test.ts`: exit 0,
   `Test Files 2 passed (2)`, `Tests 40 passed (40)`. The gate's form of it,
   `timpc-checks.mjs tests <both files> 30 'plan:>=5' 'platform:>=7' 'tags:>=2' 'before:>=3' 'hostile:>=4' 'limits:>=2' 'places:>=2' 'hints:>=4' 'hints: bundled'`:
   `40 tests passed`, `timpc-checks tests ok`. `plan:` compares with `needsOf` over 120 generated plans; `hints: bundled` builds the client's
   functions into a temporary folder, finds `templates/crm/intake/setup.json` in the `metafile` with its bytes, and removes the folder.
2. `wishesOf` through `proposeSetup` and `setupOps` on the CRM template without a problem: the test "the whole of it on the CRM template >
   goes through proposeSetup and setupOps without a problem, and a second run has nothing left", in the run above.
3. `grep -q 'setTemplateSetup(' apps/client/server/index.ts`: exit 0.
4. `node autobuild/steps/timpc-checks.mjs static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`, `timpc-checks static ok`.
   Its typecheck was answered from turbo's cache (57 of 57), so `tsc --noEmit --incremental false` was also run on `packages/server` and
   `apps/client`: no error.

Also run: `timpc-checks.mjs paths ...` ok, `timpc-checks.mjs lines 3 packages/server/package.json` ok.

## What was built

- `packages/server/src/intake/setup-wishes.ts`: `wishesOf`, `placesOf`, `SourceInfoPage`, `PlanPlaces`; pure.
- `packages/server/src/intake/template-setup.ts`: `setTemplateSetup`, `templateHintsOf`; exported as `@erp/server/intake/template-setup`.
- `apps/client/server/index.ts` registers the hints of the CRM template under the id in its `template.json`.

Rule 14: nothing generic or standard is implemented here (a join of our own plan, source info and set-up shapes), so no search was made. Used what is
there: `zod`, and `labelKey`, `wishKeys`, `parseTemplateHints` of `intake-setup`, `cleanText` and `cut` of `stage.ts`. No dependency added, no file copied.

Deviations: (each has its line in `docs/DECISIONS.md`)
- A wish that is over 1 MiB by itself counts in `more` and does not stop those after it; the brief says "stop at". It would else block every later round.
- `passedOver` also counts what the plan needs in a type or field the person does not see, and platform options left out because an existing field has no room.
- An option only the platform names is keyed by what a row holds for it (`~2` when taken). A wish the platform adds to has at most 500 options; a new
  field with only distinct names gets at most 201, so that `intake-setup` still sees "too many".
- Equal stage labels of two pipelines stay two options, so that `intake-setup` sees their outcomes differ.
- The stage column is a choice column of which at least four in five options are stages, for a row can hold a stage deleted since.

Skipped: none.

For the chain session:
- No test was renamed and `tools/test/count-baseline.json` was not touched; two test files are new (40 tests).
- The whole local run of attempt 1 (`/tmp/TIMPCS01-verify.log`) had 8 failed tests in three files of `packages/server-admin/test`:
  `restore/imports.test.ts` (1), `restore/swap.test.ts` (3), `revenue/deletion.test.ts` (4). This step changes nothing in that package. Run by themselves on
  this tree they pass: `Test Files 3 passed (3)`, `Tests 45 passed (45)`. They were not repaired: they are outside this step's paths.
  - `imports.test.ts` expects exactly two replay hooks and found a third, `voice.keep_recordings.off`. The likely cause, read from the code and not
    reproduced: it runs in the project `node`, whose files share modules, and a file before it in the same worker had registered the staff jobs
    (`registerVoiceRestoreReplay`). One try to force that order ran `imports.test.ts` first and so proves nothing. If so, it can turn red on GitHub
    too, by the order of files in a shard; `origin/main` has the same three files as this branch.
  - `deletion.test.ts` failed on rows left in the shared test database (`funnel_events_signup_id_fkey`); `swap.test.ts` first on "the first invoice is
    still stored before the second one", then on the run that left open. The cause of either was not looked for further.
