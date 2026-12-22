# TIMPCBS02b · Matching: proposing and revising

## Outcome

`proposeSetup` turns wishes into a list of items: this type is new, that field exists already, these choices are missing. A field
that fits is used and never doubled; a second run on the result maps everything. When a person then says "this type is our
existing one", `reviseSetup` matches its fields again, so they do not get a second Name and Amount.
Fields with a `role` (stage, tags, pipeline) follow in TIMPCBS03; until then they are handled as any other.

## Read

- autobuild/SPEC.md: Q40.508, Q40.515, "Corrections of the review", "Settled by the plan review"
- docs/design/part-40-settings.md: P4, P6, P10, P11; the TIMPCB block of 4.2; `intake.setup.save` in 4.3
- packages/server/src/intake-setup/ (all files), packages/server/test/intake-setup/support.ts
- autobuild/reports/TIMPCBS02.md: "Settled details"; autobuild/reports/TIMPCBS02.review.md: the open point about `keyMatches` is yours
  to settle, with a test (a field called "Телефон (SMS)" with the key `x_sms` is not a match for "SMS")

## Owns

- packages/server/src/intake-setup/match.ts, exports in index.ts; repairs in names.ts and fields.ts
- packages/server/test/intake-setup/{match,revise}.test.ts, cases in hostile.test.ts
- docs/DECISIONS.md: lines `- TIMPCBS02b: ...` at the very end, under `## Final build, track TIMPCB` (add the heading if it is missing)

## Do not change

- Everything outside "Owns", above all `packages/builder/src`, `packages/config`, `templates/crm/objects`, `tools`,
  `packages/server/test/limits` and every frozen contract. The checks passed on 21 December 2026 with this folder
  added, so no shared list needs a line; if one turns out to, stop and report it.
- Do not create or import `packages/intake`, `packages/intake-files`, `packages/intake-docs` or
  `packages/server/src/intake`: other tracks build them now. `autobuild/steps/timpcb-checks.mjs`: read it, never edit it.

## Interfaces

**`proposeSetup(w, live, hints, newId)`** as the design. One item per wish, in the order types, fields, options, look. It gets
only what the person may see, writes no key and says nothing about a hidden object (review line 5).
- **Types: many to one.** Rounds: the label or plural label equals a name of an existing type (`nameKey`, every language, `pluralName`
  too), then `keyMatches`. No match: a wished type of the same name as an earlier new one is `map` with `mapTo` that one's
  `objectId`; else `create` with note `needs_roles_grant`. `detail`: the plural label.
- **Fields: one to one within one source.** A source is one `owner` as the wish names it (a `typeId`, or a `newType`). Owner and target
  resolve through the type items: mapped, the id it names; new, its `objectId`; a repeated type key, the first. Two wishes of one source
  never share a field (two columns of one row would overwrite each other). Wishes of another source on the same type may use a
  field again, or the field an earlier source creates: `map` with `mapTo` its `objectId`.
- Rounds: (1) the label equals a label, the type is the same; (2) the label, a wider type; (3) `keyMatches`, same type; (4)
  `keyMatches`, wider type; (5) a field that another source creates, by label and fit. Each round takes all wishes in order before
  the next starts; candidates by `order`, then id. The wish's own `key` is not compared: a second run could then add a field.
  Record this reading of P6.
- Every type, field and look item gets an id from `newId`, mapped ones too (P4: the person may switch it to `create`).
- Field: `parent` is the type item's key for `newType`. An owner that is neither in the wishes nor in `live`: `leave`. `detail`: the
  type of the field, a key and no sentence; of a mapped field that gets options, their labels, at most 200 characters.
  Note `other_type_exists` when a visible field of the same name is not used because its type does not fit.
- **Options.** A choice has `optionIds`. A mapped field that lacks some stays `map`, with `order: 'last'`: `order` says "add what
  is missing". **A `map` item without `order` adds nothing, and its unmatched wishes are absent from `optionIds`**, so a person without
  the builder can map (P11). Items of `w.options`: `objectId` is the field's id; `create` with `order: 'last'` when an option is missing, else
  `map` with `mapTo`; `detail`: the labels to add. An unknown field, or one without options: `leave`; more than 200 together: `leave` and
  `too_many_options`. All wishes for one field share one plan, so an equal new label has one id.
- **Look**: `appName` cleaned to 60 code points, `logoFileId` only if it matches `ID_PATTERN`; nothing left: no item.
  `create` when no theme is live; else `map` with `mapTo` the theme. `label`: the name.

**`reviseSetup(items, w, live, hints, newId, chosen: ReadonlySet<string>): SetupItem[]`**, an addition to the design's functions.
TIMPC calls it after every saved choice. `chosen` holds the keys of the items the person has set: an item cannot say itself
whether its `create` was proposed or chosen. One engine does both; `proposeSetup` is the case without items.
- The items and their order, `key`, `objectId` and `label` stay. A chosen item keeps `choice`, `mapTo` and `order`; its field is taken
  before the rounds start. All others are matched again against the types as they now are.
- A chosen `map` whose field does not belong to the type its owner now resolves to (the person changed the type later) is void: matched again.
  A chosen `map` that does not fit stays, for `setupOps` to refuse.
- Notes, `detail` and `optionIds` are computed anew for every item. An option still to be added keeps the id it had, unless that id is an
  option of any live field; then `newId`.
- Items without a wish are dropped, wishes without an item added as proposed. Equal input gives an equal result, and revising twice changes nothing more.

Linear work (maps, no search per wish). **Existing code first** (builder rule 14): before writing a piece that is not specific to this product, look at
this repository, then at the installed packages, then once at the npm registry; the report's `Rule 14:` line
says what was looked for and used. (Expected: matching by name is specific here; no fuzzy matching.)

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s). `pnpm typecheck`, `pnpm lint` and
  `pnpm check` (about 1 minute each) may run side by side. `node tools/verify.mjs --only ...`, which the gate uses, may not:
  each start empties `.tmp/verify`, and it takes one phase a call. Formatting: `pnpm exec biome check --write <paths>`.
- When all is done, one full `pnpm verify` to its end, and nothing beside it. It takes 1,000 to 1,400 s here, more than one
  call may last: start `pnpm verify > /tmp/TIMPCBS02b-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS02b-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS02b-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS02b-verify.log`.
  Which files failed: `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** the gate looks at what you changed in the working tree. A file outside `autobuild/` and `docs/`: run the full
  verify again the same way and put `Verify: exit 0` in your review. Only files under `docs/`: run
  `node tools/verify.mjs --only check` and put `Verify: documents only, check exit 0`. Nothing: no such line. Never write a
  line for a run you did not make.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 70 'matching:>=15' 'revise:>=9' 'hostile:>=10' 'review 5:'` exits 0
- `matching:` each round; the four non-Latin pairs of TIMPCBS02 as a wished address beside an existing phone field (a new field, no
  match); two wishes of one name and source (one mapped, one new); two wished types of one name, with a live type and without, whose "Name" gives
  one field; a second run on the result (hand-written operations through `applyBatches`) only maps; `toEqual` for two equal calls
- `matching:` a `map` item without `order` has no unmatched option in `optionIds`
- `revise:` a new type switched to `map`: its fields map, references to it follow; switched back to `create`: they are `create` again with
  their old `objectId`; a field the person set to `create` stays so; a changed `mapTo` gives new `optionIds`; a colleague's new option of
  the same label is used; a chosen `map` without `order`; the first of two equal new types set to `leave`; twice is the same as once
- `hostile:` adds unknown owners and targets, and 5,000 fields in one type (results only; put the measured time in the report)
- `review 5:` a field the person cannot see (absent from `live`) is not named in any item: the item reads `create` without a note
- `... types`, `... pure` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (one after another) exit 0
- the report has `Rule 14:`, `Settled details:` (each also a line in docs/DECISIONS.md), `For TIMPC:` (when to call `reviseSetup`, that `chosen`
  must be stored with the set-up, what `map` without `order` means) and the `Verify:` line

## Out of scope

- `role` of a field and `setup.json` (TIMPCBS03); operations and keys of objects in them (TIMPCBS04).
