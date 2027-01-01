# TAS1S07 · after TAS8: the permit

Covers Q46.31. Build: opus, high. Needs: TAS1S04c.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`packages/server/src/assistant/turns/permit.ts`: the one change this message allows, asked for at most once a turn and only when a save needs it. **TAS8's reader (`assistant/permit.ts`) decides what a sentence means; this file is its caller and has no rules about words.**

```ts
export function permitSchemaOf(ctx: TenantContext): PermitSchema;                // every type the user may READ; made anew for each request
export function permitRequestOf(typed: string, schema: PermitSchema, open: boolean): { system: string; user: string };
export function permitOf(ctx: TenantContext, held: { lease: Lease; row: TurnRow }, call: { clock: CallClock; signal: AbortSignal; deps: TurnDeps }): Promise<StoredPermit | null>;   // null: everything is asked. A tool gives `run.held` and `run` (`ToolRun`)
export type StoredPermit = { permit: Permit; names: PermitNames };
export type PermitNames = { of: string; name: string; id: string }[];            // what each typed name was read as: `of` a type id, `person`, or `option:<field id>`
```

**What the reader does** (read it whole first). The whole message must be **one** sentence of the closed table `permit-forms.ts` in en, sv, de or ar, typed whole on one line; it gives a permit of one change with one value, or null. Free text and the name of a new record stand in quotation marks. Everything else is asked: a second sentence or line, "thanks", a question, a pasted character, any word left over, two ways to read it. The model is a second reader that must say exactly the same.

**What this file does, in this order**

1. **Without a request, null**: the turn is older than **10 minutes** by `created_at` (S12); less than 3 seconds are left of the call; the text cannot be a sentence: `typedParts(row.text, row.typed ?? [])` is anything but one part equal to `row.text`, or that text is blank, longer than `TYPED_MAX`, or holds a line break between its words. These looks only save a request; what they let through is judged by the reader. **The ranges are given to `typedParts` as they came**, never sorted, merged or repaired, on the text as it was sent, never trimmed: ranges that overlap, are out of order or lie outside void it all, those that touch are one part.
2. **Once a turn, also when the call dies** (S11, P22): `permit` of the turn's row is null: not asked. Before the request one statement sets the marker `{ state: 'asked' }` where `permit is null`, with lock and lease; the answer replaces the marker only. A call that finds the marker without an answer has **no permit** and never asks again; two tools of one step share one request. Stored: `{ state: 'none' }` or `{ state: 'given', permit, names }`. A stored permit is given back as it is: **`readPermit` runs once a turn**, for a second one would have a fresh, unused entry. "Used" is only `permit.changes[i].used`, set by `takeCovered` (TAS1S08).
3. **The request**: task `assistant.permit`, `askModel` with `output: PermitAnswer`, no tools, 600 tokens (the task's own). It holds the typed text, the names of the types the user may write and of their writable fields, which field a new record is called by, and whether a record is open. **Nothing else**: no other text of the message, no earlier message, no record, no name of the open one, no type or field the user may only read. It obeys the stop and the clock: `deps.state()` just before it, `maxRetries: 0`, `timeoutMs` the smaller of 5 seconds and what is left of the call, the call's own `signal`. A failure, a timeout, a cut or odd answer: `none`; the user is asked, no error. Tokens count as `ai_tokens.assistant.permit` (`countModelUsage`) and towards the turn's limits.
4. **The reading**, all with **one** `PermitSchema` object that nobody changes: `words = { typed, place, schema }`; `names = await resolveNames(ctx, namesIn(answer, words))`; `readPermit(answer, { ...words, names })`. The map is given **as it is**, with no default and nothing added: a name that is missing stops the permit. An empty list of `namesIn` is no refusal ("set this deal to Lost" needs no name): `readPermit` has the last word. `place` is `row.place`, what the browser had open, never what the model says. Up to 200 names are looked up one after another: when the call's time is over, `none`.

**What the system text must tell the model**, because the reader wants the same words: exactly one change with one value, or an empty list for anything but one plain order; `record` the name as it stands, without quotation marks and without what says whose ("Acme's" is `Acme`), or `this`; `type` only when the message names one, then in the message's word, else left out; `field` a name from the list; `piece` the value as it stands, without its quotation marks and without the mark that ends the sentence; a new record has the field it is called by and its name. The shape `PermitAnswer` fits as it is.

**`permitSchemaOf`** from `ctx.config.recordTypes` and the policy (as `resolveName` in `resolve.ts` asks it): every type the user may read, `names` its `name` and `pluralName` in every language, `create` and `update` from its `access`; **every field they may read**, never a hidden one, with `readOnly: true` where they cannot set it (`readonly`, `computed`, `autoNumber`) and on every field the store fills itself, system columns it drops on a write included: ask the one place `filled` of `CardType` in `assistant/names.ts` asks (`computed || isSystemField(type, field)`, from the repair of `recordCard`), no second list (tests: over every field of the CRM and finance types, whatever the store does not keep from a create or an update is `readOnly` here, and an order that names such a field is asked), its options with their labels in every language, `targetTypeId`; `label` the `labelFieldId` when that is a text field they may read. The request uses the writable part of the same object. With the writable types alone "set Acme to Lost" would find the deal and not see the contact.

**A type the user may not read stands in neither list** and needs no list of its own, as an earlier plan had it: its name in the message is a word left over, so the sentence is asked, and the card is the ordinary one: no code, text or number differs, nothing tells that the type exists. Adding it would also break the rule on the map: `resolveNames` answers `unclear` for it, and every sentence without a type would be asked.

**`names`** for TAS1S08, from the same map: the entry of the record and of a linked record or person that the permit's ids came from, by the text that was looked up, and for a choice `option:<field id>` with the piece and the option's id. A record meant by "this" has none.

## The holes of the first reading (H1 to H18), and who holds them now

`autobuild/archive/TAS1/wip/TAS1-draft-s07/hostile.mjs` has about 90 messages. The first member of `T(…)` is the hole.

| Holes | Held by |
| --- | --- |
| H1 a value taken back or "from … to", H2 question, condition, report, H3 "by", "per month", "less", H4 a longer name in the message, H5 a value for another field, H6 "this" beside another name, H7 swapped values, H8 the link the wrong way round, H9 create for update, H10 a create and its update, H11 a denial or question elsewhere, H12 "the new deal" | TAS8's reader: no form has such a sentence, and every word must have its place |
| H13 renamed between permit and save | ours, TAS1S08 (`names`) |
| H14 "Ja?", H15 two of one name, H16 a filled note replaced, H17 not heard | ours, TAS1S06c |
| H18 a press without the card's hash | ours, TAS1S06b |

**So the second set of rules of the earlier plan (W1 to W3, 1 to 12, their word lists, the joining by lines) is not built**: each was a guard for a reader that took words from free sentences. `check.mjs` and `brute.mjs` of the draft are that set: do not port them. `data.mjs` gives the types, records and people (add `label`, and `readOnly` where it fits). The messages it marks `ok` are mostly asked now (a create without quotation marks, two values, two lines, "thanks", Bosch that is a deal and a company): the test says for each what the merged code gives, and a change of that kind is only ever towards asking.

**One repair in TAS8's reader itself (F-94, given to this step by chain F's chain session; TAS8 changes the file no more): a longer name beside the typed one.** "Set deal Norrvik stage to Lost" with a deal Norrvik and a deal Norrvik Syd is saved by the reader, which looks for shorter names only; the user may mean the longer one, so it must ask (case `inj.name.23`). Close it in `assistant/permit.ts` and `assistant/resolve.ts`, so that no later caller can miss it: for each record or person name typed **without quotation marks**, when the person can find another one of the same kind whose label is the typed name with more words at its end, there is no permit. The look belongs to the lookup of names (`namesIn` asks, `resolveNames` answers), so that `readPermit` stays free of the database and a caller that leaves the answer out gets no permit. Compared by whole words after `foldName`, a word being what stands after a **space** ("Acme-Old" is another name, not "Acme" with a word more: many rightful saves of Acme rest on it). An error, or more rows than the lookup takes: no permit. **A longer one the person may not see changes nothing**: it must not make the reader ask, or it tells that it exists. A name in quotation marks is meant as it stands and skips the look. Tests in `permit.test.ts` and `resolve.test.ts` (cases are added, none is changed): a record, a person, a create's link, two records that start alike of which one is hidden, the quoted name. A sentence in `docs/HOWTO.md` ("Let the assistant read a sentence as an order"). Then read the 24 orders of `packages/server/test/ai-eval/cases/` against the evaluation world: each must still give a permit; one that does not is named in the report, the case is not changed.

**A hostile message that still gets a permit** is closed in this file, by the smallest look at the whole message that voids it, in TAS8's files only for the one repair above, and reported under `For TAS8:` with the message and the answer. TAS8's gap that is known: letters of another alphabet that look the same are not found as twins. Delete the draft folder at the end.

## Read

- `packages/server/src/assistant/{permit,permit-forms,resolve,decide}.ts` whole; `docs/HOWTO.md`, "Let the assistant read a sentence as an order"; `describeSchema` in `ai/loop.ts`; `packages/server/src/ai/{tasks,usage}.ts`; `askModel` with `output` in `adapters/model.ts`; `packages/server/src/assistant/turns/{store,budget}.ts`; `ResolvedRecordType` in `packages/config/src/contract.ts`; from line 1210 of `packages/server/test/assistant/permit.test.ts` the helpers and which sentences are saved

## Owns

- `packages/server/src/assistant/turns/permit.ts`; new `packages/server/test/assistant/{turn-permit,permit-hostile}.test.ts` ; the one repair above in `assistant/{permit,resolve}.ts` with cases added to `permit.test.ts` and `resolve.test.ts`, and its sentence in `docs/HOWTO.md`

## Do not change

- TAS8's `permit-forms.ts` and `decide.ts`; `permit.ts`, `resolve.ts` and their tests beyond the one repair.

## Done when

- **`permit-hostile.test.ts`: every message of the holes H1 to H12, in en, sv, de and ar where it has one, goes through our caller and the merged reader with the draft's answer and with each single change of it, on the database (one world for the file): none gives a permit**; H13 to H18 are named there with the step that tests them. Beside them clear orders do, at least three in each language, among them `create project "Roof"`, "set deal Acme stage to Lost", "Set this deal's stage to Lost" with one open
- **Typed ranges**: "Set Acme" + pasted " Holding AB" + " stage to Lost"; a pasted "-Old" glued on; a pasted "Never " in front; one pasted space; a line pasted below; no `typed` at all; overlapping, given twice, reversed, past the end, half a surrogate pair; 1,001 characters: no permit. Touching ranges, and 1,000 characters: a permit
- **"set contact Acme stage to Lost"**: none when contacts are readable but not writable, nor when they cannot be read. **"set Acme stage to Lost"**: the deal, also when a contact Acme cannot be read; none when a readable contact Acme exists. **Where the type is hidden, card, row, the model's answer and logs are the same as with no permit**, and its name is in no request
- A field the user may only read and that the sentence could mean: none; a hidden field changes nothing
- **The request read as it is sent**: a marker in the untyped part, an earlier message, the open record's name, a type and a field the user may only read, and a hidden field's name are nowhere in it. Killed before, during and after it, the stand-in answering differently the second time: asked once, the second answer never used
- **0 requests** when switched off just before, for two typed parts, two lines, 1,001 characters, and a turn 10 minutes old; a 429: one request, no permit; one that hangs: over after 5 seconds, the model step goes on and is not counted as slow
- `namesIn` and `readPermit` get the same `schema` object and `readPermit` runs once a turn, also with two tools in one step (a test that counts)
- One DECISIONS line: `- TAS1S07: which sentence allows a save is decided by TAS8's reader alone (one closed sentence a message); TAS1 only hands over the typed ranges as they came, the readable types and the names, asks once a turn, and builds no word rules of its own: a second list would only drift from the first. Types the user may not read are not given to it, because their name is a word left over anyway.`
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S07 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S07.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S07.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Write ten messages of your own that do not ask for a save, or that are partly pasted, and try to get a permit out of them with the answer that would do most harm. Check that no word rule of our own crept in and that TAS8's files are unchanged. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Using the permit (S08), more sentences than the table has (TAS8's reader), the microphone (TAS3), the live measurement KAS16 (S12b).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S07: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
