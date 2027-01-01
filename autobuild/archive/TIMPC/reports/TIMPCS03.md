STATUS: DONE

Verify: github

## Done when

1. `pnpm test packages/server/test/isolation/intake-setup.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/tables.test.ts`:
   exit 0, `Test Files 3 passed (3)`, `Tests 708 passed (708)`.
2. `node autobuild/steps/timpc-checks.mjs red`: exit 0, `timpc-checks red ok`. With all cases mounted: `Tests 23 failed | 2 passed (25)`. All 23 fail with the one message (10 at
   `propose`, 8 at `ops`, 5 at `settle`), none is skipped, and the two plain tests of the world's row pass.
3. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4649 cases, 0 failed; tenant tables covered 158 of 158; tenant procedures covered 354 of 354; tenant jobs covered 79 of 79)`.
   A first full run was red: `no-eval` read the words "import (track TIMPC)" in the header comment of the new test file as a dynamic import. The comment was reworded; the check was not touched.
4. `node autobuild/steps/timpc-checks.mjs static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`, `timpc-checks static ok`. Run once, last.

## Every case: why it fails now, and the trial with stand-in answers

Now, every case fails because the owner's own valid call is answered 404: the procedure does not exist. The message is `the owner's valid call <path> was answered 404 NOT_FOUND`, with the
path in the second column. The `save` cases stop at `propose`, which they need first.

For the trial a temporary wrapper of the test app answered `intake.setup.*`. With the right answers all 25 tests were green. Then one check at a time was left out (36 variants, each run on
the tests of its case), and every variant turned the tests red that name it. The wrapper and its test file are deleted.

| Case | Fails now at | Test | Red when this is left out |
| --- | --- | --- | --- |
| 57 | `propose` | a hidden field of the wished name and type | hidden fields filtered from what is matched; a note or a count that differs |
| 57 | `propose` | a hidden record type | hidden types filtered; a note or a count that differs |
| 57 | `propose` | an option of a hidden field | hidden fields filtered; a note or a count that differs |
| 57 | `propose` | an older plan that names the hidden things by key | the same three |
| 58 | `propose` | hostile names | cleaning; the cut at 200; text left as text (`{{ 7*7 }}` became `49`) |
| 57 | `propose` | `save`: `mapTo` a hidden field | the target must be visible; another code for an id that exists |
| 57 | `propose` | `save`: whether a hidden field would hold the values | another code for a hidden field that does not fit |
| 57 | `propose` | `save`: `mapTo` a hidden record type | the target must be visible; another code for an id that exists |
| 57 | `propose` | `save`: `mapTo` a read-only field or type | read-only is no target; another code for an id that exists |
| 57 | `propose` | `save`: one hidden target among good choices | nothing is saved when one choice is refused |
| 53 | `ops` | 20 generated set-ups | a changed grant; another changed member; a changed old rule; a rule for a role without `customize` |
| 54 | `ops` | without the feature `builder` | the feature; rights before the draft; the draft's revision in the answer |
| 54 | `ops` | without a needed grant | each of `config.publish`, `config.edit.data`, `config.edit.pages`; rights before the draft; the draft's revision |
| 54 | `ops` | a new type without `customize` | `customize`; rights before the draft; the draft's revision |
| 54 | `ops` | an item with a problem | rights before problems; rights worked out from the items (D34); rights before the draft |
| 54 | `ops` | a set-up that is too large | the same three, and `customize` |
| 55 | `ops` | a colleague's draft with other content | names of the draft in the answer; discarding it |
| 55 | `ops` | a colleague's draft with these very operations | `own` judged by content alone, not by who wrote it; the two above |
| 56 | `settle` | before publishing, also with the operations in the draft | the published check; reading the draft in place of the published version |
| 56 | `settle` | the revision of another project | the revision |
| 56 | `settle` | same id, another kind | the kind |
| 56 | `settle` | same id, another field type or record type | the field type; the record type |
| 56 | `settle` | an option missing, of a created and of a mapped item | options of created items; of mapped items; an option that is live in another field only |

## What was built

- `packages/server/test/isolation/intake-setup.test.ts`: the mount list (`BUILT` is empty) and two plain tests of the world's row.
- `packages/server/test/isolation/intake-setup-cases/{support,propose,save,ops,settle}.ts`: 23 cases.
- `world.ts`, `seedIntake`: the row of `intake_setup` with the sentinel in its labels, its revision the project's id; the table is in the list that is emptied first.
- `.env.example`: the switch, "tests only". Four lines in `docs/DECISIONS.md`, in the section of the track.

## For the builders of TIMPCS04 to TIMPCS06

- The cases write plan and set-up as rows. The projects have a finished collect run and no run of kind `propose`; `propose` must take a plan that is simply there.
- `problems` is `[]` and `more` is 0 in every proposal of `propose.ts`. `get` answers exactly what `propose` answered.
- `ops`: the order within `missing.features` and `missing.grants` is free; no other member may stand beside `state` and `missing`.
- `settle`: `fields` names exactly the items that are not live, sorted. `published_version`, `made` and the like are not asked for here.

Rule 14: nothing generic or standard is implemented (isolation tests of our own procedures), so no search was made. Used what is there: `gen.ts`, `seedIntake`, `addProject`, `stageTables`,
`callAs`, `wishesOf`, `proposeSetup`, `setupOps`. No dependency added, no file copied.

Deviations:
- The stand-in answers of the trial were not all fixed texts: they called the functions that exist (`wishesOf`, `proposeSetup`, `setupOps`) and made short checks on rows. So the trial shows that
  the cases can be met with what these functions really give. Nothing of it is left in the tree.
- Case 53 uses only set-ups of `gen.ts` on the CRM template: its other, small template is in no database. The character NUL is taken out of the names, since `jsonb` takes none.
- "A hidden option" is tested as an option of a hidden field: the configuration cannot hide a single option.
- `save.ts` also tries a read-only record type and a hidden field that does not fit (D33), more than the brief's table names.

Skipped: none.

For the chain session: `autobuild/kpi.json` has the new K1 reading, written by `kpi:k1`. No test was renamed.
