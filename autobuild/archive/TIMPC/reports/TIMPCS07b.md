STATUS: DONE

# TIMPCS07b · A name that is only an id is no name, and no name twice

**An id is no name.** Where a platform's column holds ids and its list of names lacks one, the new option is open: the item has the note `names_open`, `optionNames` holds null for that option, `detail` does not list it, and `ops` answers `not_ready` with `names_open`. `save` takes `optionNames`. A name the person gives stays when the list comes later; without one, the name of the list is there at the next `propose`.

**No name twice.** `ops` answers `stale` for a record type or field that somebody published since. The next `propose` or `save` uses the published one.

Verify: github

## How the source info tells a column of ids

Today's data tells it, so no mark was added to the source info: `SourceField.type` is `reference` and the field lists no options. Every source writes the id of what is referred to into such a cell. Pipedrive's `stage_id` and `pipeline_id` are of that type, and no other source reads pipelines today. Where the pipelines show that the rows hold labels, the column is not one of ids. Digits are never looked at.

Not covered, because nothing in the data tells it:
- A `choice` column without a list, or with a cell its list lacks (Pipedrive writes the id there, Airtable and Notion a name). Such a cell stays a name.
- A project whose first proposal is made after its source info was swept (30 days). Once proposed, the mark is in the stored wishes and outlives the sweep.
- An id that equals the label of an option the field already has uses that option, as before: it is no new one.

## Done when

- **`node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-ids.test.ts 7 'ids:>=5' 'same name:>=2'`**: `12 tests passed`, `timpc-checks tests ok`, exit 0 (8 `ids:`, 4 `same name:`). After it only the first comment line of that file changed.
- **Each guard taken out once**, the file run, the code put back:

| Taken out | What failed |
| --- | --- |
| `names_open` in `setupOps` | 4 `ids:` tests (missing list, deleted stage, person names, words deleted) |
| the search for a published twin in `ops` | `same name:` record type, field, and chosen by the person |
| "only what the person sees" in it | `same name:` not seen |
| what was chosen is compared too | `same name:` chosen by the person |
| what they knew of before is no twin | `same name:` chosen by the person |
| a name for an unknown option is refused | `ids:` person names |
| only a `reference` column | `ids:` digits |
| a `reference` with a list is none | `ids:` digits (after I made that case sharper; at first it passed without the guard) |
| rows that hold labels are none | `ids:` digits |
| a name in a second table is a name | `ids:` digits |
| a given name is kept | `ids:` list later, words deleted |
| the mark outlives the source info | `ids:` words deleted |

- **`node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup.test.ts 13 'KIMP44:>=3' 'cut:>=7' 'colleague:>=2'`**: `28 tests passed`, exit 0.
- **`pnpm test packages/server/test/intake packages/server/test/intake-setup`**: `Test Files 135 passed (135)`, `Tests 7550 passed (7550)`, exit 0.
- **`node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58`**: `timpc-checks cases ok`, exit 0.
- **`node autobuild/steps/timpc-checks.mjs static`**: typecheck 107 s, lint 95 s, check 235 s, each exit 0, `timpc-checks static ok`. It ran twice: the first run was red in `no-eval`, which read "import (" in a comment of the new test as a call. Only that comment changed.

## Plan changes needed:

none. TIMPCS08 can take the note GUARD of `s08-notes.md` as built; its point 11 reviews it.

Rule 14: nothing was searched outside the repository. The step is about our own set-up and matching. Used from here: `matchedFor` and `reviseSetup` (they also decide what is a twin), `listVersions`, `fitted`, and the helpers of the tests.

Deviations:
- **An item is a whole field with its options**, not one option. So the names go into `optionNames` inside the item, and not into `label`, which could name only one of twelve stages. "Leaves it out" is of the whole item, or `map` without `order`, which adds no option; one option alone cannot be left out. "Uses an existing option" is giving its name.
- **An item the person had chosen to have made** is covered too, by the name they gave it. When somebody published that name after the last write, `ops` says `stale`, and `propose` and `save` answer `map` in the place of `create`, also when `create` comes in that very save. Shown it, the person can choose `create` again and gets a second one.
- **`get` does not tell a twin**; `ops` does, as the brief says.
- **An expectation in `packages/server/test/intake/setup-wishes.test.ts`** (outside "Owns") changed: a stage deleted since, `77` in a `reference` column, was expected as a plain option and is now `open: true`. That is the rule of this step; the test also checks now that it is the only one.
- **The client** asks `choices` also when a name is open, and does not propose again for a name nobody gives. `sayWords` was split out of `projectWith` in `setup-client.ts`, so that a test can bring the list later.

Skipped: none. No live call belongs to this step.
