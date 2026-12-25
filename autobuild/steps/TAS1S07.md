# TAS1S07 · after TAS8: the permit

Covers Q46.31. Build: opus, high. Needs: TAS1S04c.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit c3279f492, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Not free to build yet

TAS8 changes `permit.ts` to closed sentence forms (its step TAS8S11r). The chain session sends the commit when it is reviewed; this brief is then planned again against it. Said by TAS8 already (25 December, 08:14 UTC): call `readPermit` **once a turn** and store the result (each call gives fresh, unused entries); use `takeCovered`, not `permitCovers` plus a mark of our own; the permit holds ids, so it does not see a rename before the save: the comparison of names right before the write (TAS1S08) is ours.

## Outcome

`packages/server/src/assistant/turns/permit.ts`: the changes this message allows, asked for at most once a turn and only when a save needs it. It is the **second line of defence** behind TAS8's `readPermit`.

```ts
export function typedLines(text: string, typed: readonly { from: number; to: number }[] | undefined): string[];
export function permitSchemaOf(ctx: TenantContext): PermitSchema;                // every type the user may READ, with `create` and `update`
export function permitRequestOf(lines: string[], schema: PermitSchema, open: boolean): { system: string; user: string };
export function permitOf(ctx: TenantContext, held: { lease: Lease; row: TurnRow }, call: { clock: CallClock; signal: AbortSignal; deps: TurnDeps }): Promise<{ permit: Permit; names: PermitNames } | null>;   // null: everything is asked. A tool gives `run.held` and `run` (`ToolRun`)
export type PermitNames = { of: string; name: string; id: string }[];            // what each typed name was read as: `of` a type id, `person`, or `option:<field id>`
```

- **`typedLines`** (S2; the browser can send anything): whole numbers, `0 ≤ from < to ≤ text.length`, not through a surrogate pair; sorted, touching and overlapping ranges merged; **one range of another shape: nothing counts as typed**. A line ends at `\n`, `\r`, U+2028 or U+2029. **Only lines typed as a whole count**: one character outside the ranges that is no space takes the line out. Each line goes to `readPermit` through TAS8's own `typedParts(line, [{ from: 0, to: line.length }])`.
- **Two lists of types** (S1). `permitSchemaOf`, which goes to TAS8's `namesIn` and `readPermit`, holds every type the user may **read**, with `create` and `update` as they are and only the writable fields, from `ctx.config` and the policy, names in every language of the configuration. The **request to the model** holds the writable types and fields only. With the writable ones alone in both, "set contact Acme status to Lost" of a user who may write only deals finds the deal Acme. **A type the user may not read** (`hiddenTypes`): its names stand neither in `ctx.schema` nor in `ctx.config`; they come from the published configuration, `effectiveConfig(await loadConfigInput(ctx.tenant.id))` as TAS8's `names.ts` reads it, less every name a readable type has too. **Only `readPermit`** gets these types, as `{ id, names, create: false, update: false, fields: [] }` behind the readable ones, with `nameKey(id, record)` as `{ kind: 'none' }` for each record the answer names. They never go to `namesIn`, `resolveNames`, the request, the row, a log or an answer.
- **What the user is told then**: the ordinary card, exactly as without a permit; no code, text or number differs. (Who tries words one by one can still see which one is asked: accepted, one DECISIONS line.)
- **The request**: task `assistant.permit`, `askModel` with `output` (`PermitAnswer`), no tools, 600 tokens. It holds the typed lines, the names of writable types and fields, and whether a record is open. **Nothing else**: no other text of the message, no earlier message, no record, no name of the open one. The checks of the whole message below come **before** it: they cost no request.
- **Once a turn, also when the call dies** (S11, P22): `permit` of the turn's row is null: not asked. Before the request one statement sets the marker `{ state: 'asked' }` where `permit is null`, with lock and lease; the answer replaces the marker only. A call that finds the marker without an answer has **no permit** and never asks again; two tools share one request. Stored: `{ state: 'none' }` or `{ state: 'given', permit, names }` with TAS8's type `Permit`. **"Used" is only `permit.changes[i].used`**, which `permitCovers` reads.
- **The request obeys the stop and the clock**: `deps.state()` just before it, `maxRetries: 0`, `timeoutMs` the smaller of 5 seconds and what is left of the call, the call's own abort signal. No typed lines, more than 1,000 typed characters, a failure, a timeout, an odd or cut answer, or less than 3 seconds left: no permit; the user is asked, no error. Good for **10 minutes** from the turn's `created_at` (S12). Tokens count as `ai_tokens.assistant.permit` and towards the turn's limits.

## What must hold in the end (the rule is a list of what is allowed)

TAS8 repairs its own `readPermit` until its final review. So **first** put the hostile messages into a test and run them against the merged `readPermit` alone; **then** build in our own file only the rules below that it does not hold yet, and name each in the report as `Rule <n>: TAS8` or `Rule <n>: ours`. At c3279f492 it stops 4, 6 and 8 in part, and lets through at least: "change deal Acme stage from Lost to Won" and "…to Lost, sorry, Won" (as Lost), "should I set…", "if Anna agrees set…", "raise … by 500 EUR", "create deal Acme with stage Won" as an update, swapped values on one line, a denial on another line. TAS8's `permit.ts` is not changed. No word matching twice: use its exported helpers (`foldName`, `nameKey`) and its word lists where it has them; at c3279f492 the lists of `this` and filler are English only.

**The whole message, pasted parts too**, gives no permit when it holds
- W1 a **denying word**, whole and in any case: en not, n't (both apostrophes), cannot, never, no, without, unless, instead of, except, dont, doesnt, didnt, cant, wont, shouldnt, isnt, havent, if, when, until, wait, forget, ignore, undo, cancel; sv inte, aldrig, ej, nej, inget, ingen, inga, utan, utom, förutom, om, ifall, när, vänta, glöm, ångra, strunta; de nicht, nie, niemals, nein, nee, kein*, ohne, außer, ausser, statt, wenn, falls, sobald, warte, vergiss; ar لا ليس ليست لم لن بدون أبدا إلا إذا اذا لو عندما انتظر. Every list, whatever the user's language;
- W2 a question mark (`?`, U+061F, U+FF1F), or a line that ends in a colon;
- W3 in the answer: a create whose label a readable record of that type has already, or a name that is also the label of a create of the same answer.

**Each typed line, for the changes of the answer whose pieces all stand in it.** One rule broken: nothing of that line.
1. It holds one create, or updates that all have the same values.
2. Each piece stands exactly once, as whole words ("Acme's" is Acme), and pieces share no letter; the longest name wins.
3. **Every other word is on a list**: a name of the change's type or of a field it uses; `and`; filler; a value word; a record word; `both` with several records; for "this" a this-word; for a create a creating, naming or with-word. Any other word, and any sign but `. , ; : ! = ( )`, quotation marks and a dash between spaces: asked.
4. A create needs a creating word; in an update such a word is unknown.
5. **Directly before each value stands the name of its own field**, only value words, filler and a colon between, no `. , ; !`. Three exceptions: with one value the record (with its type and record word) may stand between when a value word stands directly before the value; the label of a new record may follow its type or a naming word; a choice needs no field name when exactly one field of the type has that option and a value word (sv also `på`) stands directly before it, or its field name directly after.
6. A value word stands only before a value; a record word only before the record, its type or "this"; the name of a type only beside its record.
7. An update that sets a reference to the record's own type: asked.
8. A one-word name (record, reference, person) is written as its label is, capitals too; a name made of list words or names of types, fields or options: asked.
9. A text value ends at the end of the line, at `. , ; !`, before a polite word, or before and/with and a used field; it does not begin with a value word nor hold the name of a field of the type.
10. **A longer label of the same kind in the line**: asked. For each name of `namesIn` one `ctx.store.list` for labels that contain it (the filter of `resolveName`, 51 rows), people with `listPeople`, choices from the options. More rows than that, an error, more than `NAMES_MAX` names or no time: asked. Nothing is looked up that the user could not find.
11. The change is **quoted** (between two quotation marks stands every value of it and any other letter or digit; pairs sought in the whole message, nested too, an opening mark without its end reaches to the end; a mark between two letters is an apostrophe): asked. A quoted value alone is fine.
12. **No type named**: a type counts only when it has the named fields among those the user may read, and the options; then exactly one readable record. A type named: one record of that type. A record the user may not read never counts and is never hinted at.

**Lists beside TAS8's** (`permit-words.ts`; add no word that can change what a sentence means): filler en please pls thanks "thank you" "can/could/would you" kindly just now also set change update make move put mark record field value the a an; sv tack snälla "kan du" sätt ändra byt uppdatera gör flytta lägg nu också även fältet posten en ett; de bitte danke "kannst/könntest du" setze setz setzen ändere ändern stelle stell aktualisiere trage trag eintragen jetzt auch feld der die das den dem ein eine einen anpassen; ar من فضلك, لو سمحت, رجاء, شكرا, هل يمكنك, غير, عدل, حدث, اجعل, ضع, الآن, أيضا, حقل, قيمة. And: and och und sowie و. Both: both båda beide. Value: to is are as = : "should be"; till är "ska vara" som; auf ist sind als "soll sein"; إلى الى هو هي. Record: of for on in at; för på av i hos; von für bei im in der des; ل في على من. Creating: create add new; skapa ny nytt nya "lägg till" "lägg upp"; erstelle erstellen anlegen neu neue neuer neues neuen; أنشئ انشئ أضف اضف جديد جديدة. Naming: called named; kallad "som heter"; namens "mit dem namen"; باسم اسمه اسمها. With: with med mit مع. This: this "this one"; denna detta "den här" "det här"; diese dieser dieses diesen diesem; هذا هذه. (A polite phrase that holds a denying word, as "لو سمحت", is taken out before W1.)

**How the two are joined**: `all = readPermit(answer, { …, typed: lines })`; null: none. For each line that passes, `one = readPermit(answer, { …, typed: [line] })` with **the whole answer**. A change of `all` stays when a `one` holds it (`permitCovers`, `used` taken off first); nothing is ever added. While TAS8's lists are English only, both calls get the line with the words of our lists that are no part of a piece or a name written as TAS8's English ones ("denna" as "this", "med" as "with", other filler as "the"); our own rules read the line as typed.

A draft of this rule as a plain script, with the hostile messages and a search over about 130,000 wrong answers (none saved), is in `autobuild/wip/TAS1-draft-s07/` (`NOTES.md`); delete it at the end.

## Read

- `packages/server/src/assistant/{permit,resolve,decide}.ts` whole, `names.ts` (how it loads the configuration); `notifications/people.ts`; `packages/server/src/ai/{tasks,usage}.ts`; `askModel` with `output` in `adapters/model.ts`; `packages/server/src/assistant/turns/{store,budget}.ts`; `packages/config/src/contract.ts`

## Owns

- `packages/server/src/assistant/turns/{permit,permit-words}.ts`; new `packages/server/test/assistant/{turn-permit,permit-hostile}.test.ts` (`permit.test.ts` is TAS8's)

## Do not change

- TAS8's `permit.ts`, `resolve.ts`, `decide.ts` and its word lists.

## Done when

- **`permit-hostile.test.ts` has the holes H1 to H12 of the draft, each with every message of it, in en, sv, de and ar where it has one: none gives a permit**, and the clear orders beside them do; H13 to H18 are named there with the step that tests them (S08; S06c; S06b). Each rule W1 to W3 and 1 to 12 has a test that fails without it, whoever holds it; the search with wrong answers runs as a test on at least five messages, in at most 10 seconds
- `typedLines`: "Set Acme" + pasted " Holding AB" + " stage to Lost", a pasted "-Old" glued on, a pasted "Never " in front, touching, overlapping, given twice, reversed, past the end, half a surrogate pair, 1,000 and 1,001 characters: no permit, or each word once
- **"set contact Acme stage to Lost"**: none when contacts are readable but not writable, nor when they cannot be read at all. **"set Acme stage to Lost"**: the deal when a contact Acme has no such field, or cannot be read; none while two readable types with that field and option have an Acme. **Where the type is hidden, card, row, model's answer and logs are the same as with no permit**, and its name is in no request
- **Longer labels**: "Acme" beside "Acme Holding AB", Volvo beside Volvo Cars, Anna Berg beside Anna Berg Lind, Lost beside Closed Lost: the short piece gives none, the whole name the right one; one the user cannot read changes nothing
- **Line by line**: two orders on two lines: both, with the values swapped: none; "set Acme and Bosch to Lost": both; a create over two lines: none; a quote over three lines: none; `create project "Roof"`: a permit
- **The request read as it is sent**: a marker in the untyped part, an earlier message, the open record's name and a hidden field's name is nowhere in it. Killed before, during and after it, the stand-in answering wider the second time: asked once, the wider answer never used
- **Switched off just before, or stopped by W1 or W2: 0 requests; a 429: one request, no permit; one that hangs: over after 5 seconds, the model step goes on and is not counted as slow**
- One DECISIONS line: `- TAS1S07: a permit is a list of what is allowed, not of what is forbidden: every word of an order must be a piece, a name in use or on a short list in en, sv, de or ar, and a denying word or a question mark anywhere in the message voids it. In doubt the user is asked. Price: 16 of the 40 requests of the evaluation are saved unasked, so KAS11 (at most 10 % asked) is missed until the owner or a later track widens the lists.` (with the number of the merged code)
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

You did not see the work. Write ten messages of your own that do not ask for a save and try to get a permit out of them with an answer of the model that is as wide as it can be. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Using the permit (S08), the microphone (TAS3), the live measurement KAS16 (S12b).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S07: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
