STATUS: DONE

# TIMPCBS03 · Stages, tags, pipelines and the template hints

Added `stages.ts` and `template.ts` in `packages/server/src/intake-setup/`, `templates/crm/intake/setup.json`,
`packages/server/test/intake-setup/{stages,template}.test.ts` and ten lines in `docs/DECISIONS.md`. Changed `match.ts` (the
calls) and `index.ts` (`parseTemplateHints`).

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 95 'stages:>=11' 'tags:>=2' 'pipeline:>=3' 'hints:>=8' 'review 7:'`
  -> `158 tests passed`, `timpcb-checks tests ok` (stages 21, tags 3, pipeline 4, hints 25, review 7 1)
- `stages:` on the CRM template: "Qualified", "Closed won", "Closed lost", "Demo booked" under the label "Deal stage" (`meets by label, won
  goes to won, ...`); two pipelines that share "Demo booked" (`makes one option of a stage two pipelines share, and notes it`);
  `adds a won stage when the field has no won option`; `gives stages with no room left a field of their own` (exactly 200 reached)
- `stages: without a hint`: a new type with two pipelines gives one `create`, one `map` to its `objectId`, one id for the shared stage; the same
  on an existing type. `stages: a person changes the set-up`: mapped to `deal`, both go to its stage field, won to won; and back
- `stages: a second run on the result`: hand-written operations through `applyBatches`, on the CRM template and on a new type; no option added
- `hints:` every name of `setup.json` exists in the template with a fitting type; 21 broken inputs give issues
- `review 7:` the sources of the folder hold no file access, no dynamic import, no `templates/`
- `... types` -> `timpcb-checks types ok`; `... pure` -> `timpcb-checks pure ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another -> exit 0 each
- `pnpm verify`, one full run on the final code -> `verify: ok in 1591.7 s`, `exit 0`; 50,898 tests passed, none failed, 46 skipped

Verify: exit 0

Also run, not kept (TIMPCBS05 builds the generator): 15,000 generated set-ups on the CRM template with roles, outcomes and up to 200 options,
on the final code, published with the real `applyOps`, proposed again, and revised with up to four random choices. No second run added a field
or an option, no published field had more than 200 options, and every revision made twice was equal without a new id. In a few of these
set-ups one thing differed on the second run, see "Known limit". Earlier rounds of it found three faults, now repaired: confirming one stage
item moved the first one off its field (two cases, each with a test), and the pick of won and lost changed with the state of an item.
Time for one `proposeSetup`: 5,000 stage wishes with 5 options 0.3 s with a hint, 1.7 s without; 1,000 with 100 options each about 1 s.

**Known limit.** An ordinary or pipeline wish of another source may use the stage field by its label (settled detail 3). If it adds a label
there that a stage wish has as won or lost, the stage goes to the won or lost option in the first run, and to the added option when
matched again after publishing. Nothing is added twice. It needs two old types that become one, and a closing stage's label in a column without a role.

## Settled details:

Each is also a line in `docs/DECISIONS.md`.

1. "One owner" of stage wishes is the record type the owners become. Without a hint the first wish is the first with options that is not left
   out; one without options follows it. Tags share a field by the same rule, also without a hint.
2. A stage or tags wish with options is a `choice` or `multiChoice` whatever its old type. A tags hint needs a `multiChoice` field.
3. The stage field is taken for ordinary wishes of the same source; another source may use it like any field (plan review 2).
4. Won goes to won unless another stage wish of the field has that label as an open stage: then all of them meet in one new option, in any
   order. A stage without an outcome follows the won or lost of its label.
5. `shared_stage` stands on every item concerned, not when all that met are won, or all lost, also when their labels are equal.
6. Options wished for the stage field itself (`Wishes.options`) are stages too.
7. `order` is `last`; `proposeSetup` cannot know whether the person can read a record of the type.
8. A stage or tags item mapped to a field that can hold it has no `other_type_exists` and no `became_text`. `too_many_options` stays after the
   person confirmed the field of its own.
9. The key `pipeline` or `x_pipeline` is found whatever the field is called; with fewer than two options the wish is `leave` all the same.
10. `parseTemplateHints` also refuses one option for won and lost, and an option id of more than 100 characters.

## For TIMPC:

- `parseTemplateHints(data)` takes the parsed content of `templates/crm/intake/setup.json`. Read the file with the code beside the template's own
  reading, where track TIMPP will read `concepts.json`; that loader does not exist yet, and nothing in this folder may load a file.
- Set `order: 'first'` on the items that add stages when the person can read no record of the type (P8), and put their keys into `chosen`:
  `reviseSetup` gives every other item `last` again.
- Several stage items (one per pipeline) or tags items can have one `mapTo`. For stages a record is in one pipeline, so take the stage of
  that one; the values of several tags columns must be joined, else one overwrites the other.
- A stage item without options that is mapped has no `optionIds`: its values must be matched by the option labels.

For TIMPCBS04: `baseName(wish, label)` in `stages.ts` gives the base of a new key. `wantedByRole` and `fitsRole` (with `sharedRole`) replace
`wantedField` and `fitsField` for a wish with a role: a stage wish may use a `multiChoice`, and its old type may be `text`. `setupOps`
does not get the hints: an option whose id in `optionIds` is in the field already needs no room, whatever its label. The item that
creates a field can stand after one that is mapped to it.

## Rule 14:

Looked for: a schema check, and mapping of CRM stages to won and lost. This repository: `wantedField`, `fitsField`, `planOptions` with `pick`,
`hasRoom`, `labelKey` and `keyName`, all used. Installed: `zod`, used for `parseTemplateHints`. npm registry, one search, made after the code was
written ("crm pipeline stage mapping"): the results I read were stream and CI pipeline packages, none fitting. No package added, no file copied.

## Deviations:

- `wantedField` and `fitsField` are called through `stages.ts`, not from `match.ts` directly for wishes; ordinary wishes get the same result.
- A stage wish with no room in the shared field makes `match.ts` match all once more with it among the ordinary wishes, so that the second
  run finds the same fields.

## Skipped:

None.
