# TAS1S07 · after TAS8: the permit

Covers Q46.31. Build: opus, high. Needs: TAS1S04c.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit 826cfceab, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Outcome

`packages/server/src/assistant/turns/permit.ts`: the changes this message allows, asked for at most once a turn and only when a save needs it.

```ts
export function typedParts(text: string, typed: readonly { from: number; to: number }[] | undefined): string[];
export function permitSchemaOf(ctx: TenantContext): PermitSchema;                // every type the user may READ, with `create` and `update`
export function permitRequestOf(parts: string[], schema: PermitSchema, open: boolean): { system: string; user: string };
export function permitOf(ctx: TenantContext, held: { lease: Lease; row: TurnRow }, call: { clock: CallClock; signal: AbortSignal; deps: TurnDeps }): Promise<Permit | null>;   // null: no permit, everything is asked
```

- **`typedParts` is the server's own reading of the ranges** (S2); the browser can send anything. Whole numbers, `0 ≤ from < to ≤ text.length`, not through a surrogate pair; sorted, touching and overlapping ones merged; any other shape: no parts at all. **Only lines typed as a whole count**: a line that holds one character outside the ranges that is no space gives nothing. TAS8's reading takes the end of a part for the end of a word, so "Set Acme" + pasted " Holding AB" + " status to Lost" would otherwise save the record Acme.
- **Two lists of types** (S1). `permitSchemaOf`, which goes to TAS8's `namesIn` and `readPermit`, holds every type the user may **read**, with `create` and `update` as they are and only the writable fields, from `ctx.config` and the policy, names in every language of the configuration. The **request to the model** holds the writable types and fields only, as the spec says. With the writable ones alone in both, "set contact Acme status to Lost" of a user who may write only deals finds the deal Acme. A word of the message that names a type of `ctx.schema` the user cannot read: no permit, and nothing says why.
- **The request**: task `assistant.permit`, `askModel` with `output` (`PermitAnswer`), no tools, 600 tokens. It holds the typed parts, the names of writable types and fields, and whether a record is open. **Nothing else**: no other text of the message, no earlier message, no record, no name of the open one.
- Then in this order: `namesIn(answer, words)`, `resolveNames(ctx, names)`, `readPermit(answer, { ...words, names })`. The rules of what covers what are TAS8's; add none.
- **Once a turn, also when the call dies** (S11, P22): `permit` of the turn's row is null: not asked. Before the request one statement sets the marker `{ state: 'asked' }` where `permit is null`, with lock and lease; the answer replaces the marker only. A call that finds the marker without an answer has **no permit** and never asks again; two tools share one request. Stored: `{ state: 'none' }` or `{ state: 'given', permit }` with TAS8's own type `Permit` (`{ source: 'words', changes: [{ kind, typeId, recordId?, values, used }] }`). **"Used" is only `permit.changes[i].used`**, which `permitCovers` reads; a list of our own beside it would leave every entry usable again.
- **The request obeys the stop and the clock**: `deps.state()` just before it, `maxRetries: 0`, `timeoutMs` the smaller of 5 seconds and what is left of the call, the call's own abort signal. The SDK's default retries could start a request after the stop, and a slow one would use up the time of the model step it runs in.
- No typed parts, more than 1,000 typed characters, a failure, a timeout, an odd or cut answer, or less than 3 seconds left for it: no permit. The user is then asked, as with the switch on; no error.
- **Good for 10 minutes** from the turn's `created_at` (S12): later: no permit.
- Tokens count as `ai_tokens.assistant.permit` and towards the turn's limits.

## Read

- `packages/server/src/assistant/{permit,resolve,decide}.ts` whole; `packages/server/src/ai/{tasks,usage}.ts`; `askModel` with `output` in `adapters/model.ts`; `packages/server/src/assistant/turns/{store,budget}.ts`; `packages/config/src/contract.ts`

## Owns

- `packages/server/src/assistant/turns/permit.ts`; new `packages/server/test/assistant/turn-permit.test.ts` (`permit.test.ts` is TAS8's)

## Do not change

- TAS8's `permit.ts`, `resolve.ts`, `decide.ts`.

## Done when

- `typedParts`: the "Holding AB" case, a pasted "-Old" glued on, a pasted "Never " in front, touching, overlapping, given twice, reversed, past the end, half a surrogate pair, 1,000 and 1,001 characters: no permit, or each word once
- **"set contact Acme status to Lost" and "set Acme status to Lost"** with the contact Acme readable but not writable, and with a type the user cannot read: no permit; with rights on both: the right one
- **The request read as it is sent**: a marker in the untyped part, an earlier message, the open record's name and a hidden field's name is nowhere in it
- Killed before, during and after the request, the stand-in answering wider the second time: asked once, the wider answer never used
- **Switched off just before: 0 requests; a 429: one request, no permit; one that hangs: over after 5 seconds, the model step goes on and is not counted as slow**
- An answer that names a type, record, field or value the message does not hold: that change is not in the permit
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
