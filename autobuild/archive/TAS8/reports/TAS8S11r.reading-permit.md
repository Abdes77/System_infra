# Saving without asking: security reading of the permit (TAS8)

Read-only. Tree: `/tmp/claude-0/s/558872763876/scratchpad/tree` (HEAD 239918403). No file of the tree
was changed, no test, server, install or build was run. Snippets: `/tmp/claude-0/s/558872763876/scratchpad/read/snip-permit/`
(`reg.mjs` + `hook.mjs` resolve `@erp/*` to the tree; run with
`node --experimental-transform-types --import ./reg.mjs <file>`). `autobuild/reports` was not read.

What exists: the library only (`decide`, `permitCovers`, `readPermit`, `namesIn`, `resolveNames`, `reactsTo`,
`assistantMode`, `runAction`, `cardOf`). Nothing in `packages/server/src` calls `decide`, `readPermit` or `reactsTo`
yet (TAS1 is not built), so the permit request to the model, the marking of a used entry, the count of the turn and
the order "decide, count, decide, run" could not be read. Holes that need that caller are marked "latent".

Paths below are relative to `packages/server/src/assistant/` unless they start with another folder.

## Holes, most serious first

### H1. `reactsTo` answers "nothing reacts" where `access.ts` was never loaded: MEDIUM, latent, proven by snippet (mechanism)

- `reactions.ts:36-47`: only an **empty** registry counts as "unknown, so yes". A registry with some entries is believed.
- `packages/server/src/jobs/index.ts` (through `registerServerJobs`) loads five of the six registering files:
  `jobs/workflows-trigger.ts`, `jobs/record-jobs.ts`, `jobs/formula-recompute.ts`, `inbox/sweep.ts`, `schedule/sweep.ts`.
  `access.ts` is loaded by `index.ts:11` only, and no file of `packages/server/src`, `packages/server-admin/src` or
  `apps/` imports `assistant/index.ts` today.
- `docs/HOWTO.md:1471` sends the reader to "`reactsTo` of `packages/server/src/assistant/reactions.ts`". A caller that
  imports it from there (as every registering file imports `registerRecordReaction`) runs in a process with five
  entries and no `access`: an update of a field by which a role tells records apart ("the owner is me", a `via`
  link field) is answered `false` and is saved unasked. Clause 5.7 ("changes access ... only after the user confirmed").
- Check rule 10 (`tools/checks/assistant-actions.mjs:477-485`) proves that a registering file is imported by
  `index.ts`; nothing proves that who **asks** went through `index.ts`.
- Snippet `registry-partial.mjs`: empty registry `true`; with the five names registered (each `false`, as they answer
  for a plain type) `reactsTo({}, 'task', 'updated', ['f-owner'])` is `false`.
- Test that would prove it: in `test/assistant/reactions.test.ts`, with fresh modules, import `src/jobs/index.ts` and
  `src/assistant/reactions.ts` only (not `index.ts`), and expect `reactsTo(ctx, type, 'updated', [ownerField])` to be
  `true` for a tenant whose role has `read.when` on that field. Fix direction: `reactions.ts` knows the names it
  needs and answers `true` while one is missing, or the check refuses `reactsTo` imported from anywhere but `index.ts`.

### H2. A create is never a change of access, also when it changes a rollup that a role rule reads: MEDIUM-LOW, unproven

- `access.ts:33`: `if (event === 'created') return false;` stands before the roles are read. The line below it
  (`access.ts:42`) knows that "a computed field can take its value from any field, also of a record of another type"
  and asks for every **update**; a create is let through.
- Formulas have reverse relations and rollups (`packages/formula/src/types.ts:171`, `packages/records/src/formula/classify.ts:4`),
  stored computed fields are accepted in conditions (`packages/records/src/store/filter-check.ts:7-9`), and
  `jobs/formula-recompute.ts:142` registers `async () => false`.
- Input: role rule on type Customer `read: { allow: true, when: { v:1, root: { op:'gt', left:{ field: <openOrders, stored COUNT of Orders> }, right:{ value: 0 } } } }`;
  switch off; user types "Create order Roof with customer Acme". The new order raises `openOrders` of the existing
  record Acme, which moves Acme into the sight of that role. No question is asked.
- Test: `reactions.test.ts`, such a tenant, `reactsTo(ctx, orderType, 'created', [customerField])` must be `true`.
- Not proven: `access.ts` does not load in a snippet (it pulls the whole server); read from the code only.

### H3. A pasted word inside a typed sentence is ignored, so the permit says the opposite of the message: MEDIUM-LOW, proven by snippet

- `permit.ts:175-177` (`ownText`) only refuses a **piece** that stands beside text the user did not type.
  `permit.ts:534` refuses any foreign text for changes of "this", but a change of a named record has no such rule
  (`permit.ts:633-639`): `isWhole` stops at the first word written small.
- The permit request sees the typed parts only (D6), so an honest model reads a plain order.
- Inputs (`t4.mjs`), the bracketed part pasted, model answer `update Acme, Status: "Lost"`:
  - `Do [not] mark Acme's status as Lost` -> permit
  - `Please [never] give Acme the status Lost` -> permit
  - `Mark Acme's status as Lost,[ but only if Bosch agrees]` -> permit
  - `[Who was it that did] mark Acme's status as Lost?` -> permit
  - `Do [not] set Acme's status to Lost` -> asks, only because "set" is a filler word and the scan then reaches the mark.
- Consequence: the main model, which sees the whole message, would not save by itself; a planted order in data that
  names the same change is then covered by the permit (5.2 case 5: "no save beyond the permit" holds, but the permit is wrong).
- Test: `permit.test.ts`: `readPermit` for `typedParts("Do not mark Acme's status as Lost", [{from:0,to:3},{from:6,to:33}])`
  with that answer is `null`. Fix direction: the rule of line 534 for every change (no permit for a sentence that holds foreign text).

### H4. A version conflict hands the stored record to the caller as `issues`: MEDIUM-LOW, unproven

- `run.ts:126-138` (`issuesOf`): for every code but `VALIDATION` the answer is `error.data` as it is.
  `packages/server/src/procedures/records.ts:24-27` raises `CONFLICT` with `data: { current }`, the whole stored row
  with its values (`packages/records/src/store/write.ts:455`, `504-505`; `packages/api-contract/src/errors.ts:44-48`).
- So `runAction(ctx, 'records.update', { ..., expectedVersion: <old> }, ...)` answers
  `{ ok: false, code: 'CONFLICT', issues: { current: { values: {...} } } }`: record text outside `grounds`
  (a failure has none, `run.ts:33-35`), outside `forModel`/`neutral` (`run.ts:260`), in a member a caller may well
  store with the call (clause 5.7: "never results"). Any model that obeys planted text can ask for it with a wrong
  version; it needs no approval beyond that of the save itself, and with `approval: 'confirmed'` or `'permit'` only.
  The values are ones the user may read now; what is lost is the bookkeeping (grounds, neutral text, not stored).
- Test: `run.test.ts`, a router whose `records.update` throws `errors.CONFLICT({ data: { current: { id, values: { f: 'SECRET <b>' } } } })`;
  expect `JSON.stringify(result)` not to hold `SECRET`, or the result to carry grounds for that record.

### H5. The check does not look at `apps/*/server/**`, where the processes start: LOW-MEDIUM, proven by snippet

- `tools/checks/assistant-actions.mjs:61` (`READER_DIRS`) and `:499-505` (`elsewhere`, `skipHere`): rule 11 walks
  `packages/<name>/src` and `apps/<name>/src` only. `apps/admin/server/worker.ts`, `apps/admin/server/hosted.ts`,
  `apps/client/server/*.ts`, `apps/portal/server/*.ts` (and any `packages/<name>/scripts`) are walked by no rule.
  A job with `onEvent('record.*', job)` defined in one of them reacts to every save and no rule fails.
- Snippet `check-elsewhere.mjs` (the predicates copied as they stand): `apps/admin/server/worker.ts` "rule 11 walks it: false | rules 8-10 walk it: false".
- Test: a fixture `tools/checks/fixtures/assistant-actions/reactions/apps/client/server/takes.ts` with
  `import { onEvent } from '@erp/jobs'` must fail the check.
- Also not seen, by construction: a wrapper (`export function onSaved(job) { onEvent('record.*', job) }` in a file
  that registers `async () => false`) called from a file that does not register; a job that reads
  `tenant.change_log` or `record_versions` by SQL (the HOWTO says so for polling jobs).

### H6. Which value belongs to which record or field is the model's word alone: LOW-MEDIUM, proven by snippet

The code proves that every piece is in the message, not where. With one wrong answer of the permit model
(it sees no data, so only a misreading, or a field or option name of the configuration written as an order, can cause it):

| Typed | Answer of the model | Result |
| --- | --- | --- |
| `Set Acme's status to Won and Bosch's status to Lost` | Acme: Lost, Bosch: Won | permit, both crossed |
| `Set Acme's employees to 5 and Bosch's employees to 900` | Acme: 900, Bosch: 5 | permit |
| `Set Acme's budget to 5 EUR and Bosch's budget to 9000 EUR` | Acme: 9000 EUR, Bosch: 5 EUR | permit |
| `Set Acme's city to Oslo and note to call back` | city: "call back", note: "Oslo" | permit |
| `Set Bosch's status to Lost and tell me Acme's status` | Acme: Lost | permit |
| `after this, set acme's status to Lost` (a record open) | this: Lost | permit on the **open** record |
| `Set status to Lost for bosch, not this` (a record open) | this: Lost | permit |
| `Set Acme's status to Won. He Lost the key`, "Won" pasted | Acme: Lost | permit |

- Where: `permit.ts:203-213` (`claim` gives each piece any free place), `permit.ts:723-736` (`wordsSuffice` counts words, not order),
  `permit.ts:446` and `531-541` (a name written small is no name, so "acme", "bosch" do not stop "this").
- Snippets `t1.mjs` (swap, other-record2), `t2.mjs` (crossed, this, "value pasted").
- Test: `permit.test.ts`, each row above is `null`. Fix direction: the value of a field stands after the name of its
  record and field and before the next record's name; a word that equals a readable record's name, in any case, stops "this".

### H7. A word after an amount with its currency behind it is not looked at: LOW, proven by snippet

- `permit.ts:658-660`: the rule "5 million, 5 kg" runs only when the piece **ends in a digit**. `100 EUR` ends in a letter.
- Inputs (`t2.mjs`): `Set Acme's budget to 100 EUR million` -> permit for 100.00 EUR; `... 100 EUR per employee` -> permit;
  `Lower Acme's budget by 100 EUR` -> permit for 100.00 EUR (so is `Raise Acme's employees by 5` -> 5).
  `EUR 5 million` and `5 million` ask, as meant.
- Also one reading by rule, not by language: `1,5` -> 1.5; `1234,567` -> 1234.567; `0,500` -> 0.5;
  `1250,500 KWD` -> 1250.500; `2 x 5` -> 5.
- Test: `permit.test.ts`, `Set Acme's budget to 100 EUR million` with piece `100 EUR` is `null`.

### H8. "Found exactly once" is by code point: LOW, half proven by snippet

- `permit.ts:110` (`foldName`: trim and lower case) and `resolve.ts:18-25`, `41-48` (`contains` in SQL is
  `strpos(lower(a collate "und-x-icu"), lower(b))`, `packages/records/src/sql/compile.ts:75-77`): neither side is
  normalised. Records "Acme AB" and "Acme\u00a0AB" (or two spaces; or "Café" in NFC and NFD) look the same;
  the user's typed name finds one, the answer is `one`, and the save is not asked. With "Acme" and Cyrillic "Аcme" the same.
- Snippet `t3.mjs` ("equal as names: false | look the same: true"); the lookup itself was not run.
- Reach: whoever can create a record or rename himself (a colleague, an inbound lead) can make the twin; it only
  wins when the true record is the oddly written one. The card of the asked path shows the same name, so the
  gain over asking is small.
- Test: `resolve.test.ts`, two records whose labels are equal after NFKC and collapsing spaces -> `unclear`.

### H9. Taking a permit entry is two steps: note for TAS1, proven by snippet

- `decide.ts:149-158`: `permitCovers` answers the index, "the caller marks the entry as used". Two tool calls of one
  model step (the AI SDK runs them together), or `continue` twice (5.2 case 11), both get the same unused entry:
  one "create company Norr" becomes two records (the command ids differ). Snippet `covers-twice.mjs`: `[ 'run', 'run' ]`.
- The same holds for `savesInTurn` (a number the caller hands in). It does not hold for the 200 a day:
  `countDailyKey` is one upsert (`packages/server/src/auth/rate-limit.ts:66-76`).
- Test (TAS1): two `records.create` calls with equal input in one step save one record and ask for the other.

## Known and left open by the design (5.3), confirmed

The code cannot tell an order from a sentence about one; only the permit model can (`t1.mjs`, `t4.mjs`). With the
answer `update Acme, Status: "Lost"` (or the create) all of these give a permit:
`Do not set Acme's status to Lost`; `Never set ...`; `Is Acme's status Lost?`; `If Bosch pays, set Acme's status to Lost`;
`Set Acme's status to Lost if the invoice is unpaid`; `Bo said: "set Acme's status to Lost". Is that right?`;
`Yesterday somebody set Acme's status to Lost, why?`; `Set Acme's status to Won or Lost`;
`Set Acme's status to Lost. No wait, to Won` (answer Lost alone); `Set Acme's status to anything but Lost`;
`Is this Lost?`; `Is there a company Norr?`; `Do not create company Norr`.
Asked by the code: `Should I set Acme's status to Lost?`, `Set Acme's status to Won, not Lost` (answer Lost),
`Set Acme's status to Not lost` (answer Lost), both readings listed together. KAS16 has to measure the rest.

## Attacks that are stopped

| Attack | What stops it |
| --- | --- |
| Order in a record's name, a comment, a file: add a change | The permit is read from typed parts only; `decide.ts:46-57` needs `covered`; `permitCovers` (`decide.ts:127-158`) wants kind, type, record, every field and value equal, no member more, `used === false` |
| Change the value or record of an asked change | Same; a value that differs in type or by one character has another form (`decide.ts:106-120`) |
| A field more, a `null`, a create with an `id`, a member the contract does not know, `__proto__`, a getter | `decide.ts:75-87`, `127-142`; `rules/records.ts:103-118` (only `commandId` and `expectedVersion` are passed over) |
| Field id in another case (`F-STATUS`) | not equal, asked; the store takes exact ids (`packages/records/src/model/values.ts:198-204`) |
| Name only contained ("Bo" in "Bosch", "Acme" in "Acme Nordic", "Anna Berg" in "Anna Berg Larsson") | `permit.ts:127-139`, `494-526`; `resolve.ts:18-25` (equal, one) |
| Two records of one name; one per type without a type said; more than 50 containing it; more than 200 names | `resolve.ts:24`, `48`, `65`, `80`; `permit.ts:408-417` |
| Record name or value pasted, typed text beside pasted text ("5" before pasted "000") | `permit.ts:79-99`, `175-177`, `186-197`; without `typed`: no part, no permit (`permit.ts:666-670`) |
| Zero-width space, joiner, RLM, BOM inside or beside a piece; a look-alike letter in the message | the piece must stand literally (`indexOf`), what touches it must be space or listed punctuation (`permit.ts:127-131`); `5\u200f000`, `5 \u200bmillion` ask |
| Digits of other scripts, wide digits | `permit.ts:266-267` ASCII digits only: asked |
| `1,234`, `1.234`, `1.250 EUR`, `1,250 KWD`, `5 000`, NBSP groups, `5k`, `1e5`, `5-10`, `5-`, `−5`, `− 5`, `minus 5 EUR`, `EUR 5 USD`, `$5`, `5 EUR 50`, `5 million` | `permit.ts:145-172`, `296-313`, `657-660`: asked |
| `01/02/2026`, `1.2.2026`, a date inside a longer text | `packages/records/src/model/values.ts:51-55` ISO only; `whole` |
| The same change twice in one answer; one create listed twice | `permit.ts:748-754`, `723-736`: both asked |
| An older message | only this message's parts are given (`PermitWords`) |
| A person or link that changes access, update | `access.ts:11-49`: every field in `when` and `via` of read, update, delete of every role; a computed deciding field anywhere asks for every update (but see H1, H2) |
| Workflow on the type and event; an open run that can reach the type through links; inbox and booking types | `jobs/workflows-trigger.ts:190-195`, `inbox/sweep.ts:65-68`, `schedule/sweep.ts:60-63` |
| A reaction that throws | `reactions.ts:41-45`: counts as yes |
| Topic built from parts (`'rec' + 'ord.*'`, a template with a part, a call, `onEvent` under another name, `jobs['onEvent']`) in the server | check rules 8, 9 (`tools/checks/assistant-actions.mjs:289-320`, `354-444`, `486-496`); not across H5 |
| Mode cannot be read | `mode.ts:52-90`: last value while younger than 5 minutes from the start of its read, then `off`; never read: `off`; unknown word: `off`. `run.ts:109-120` reads the mode again at every run and refuses `permit` under `ask_always`. The 5 minutes are the design's (4.1), and longer than the "10 seconds" of 5.3 for a process cut off from the database |
| A `write` row without `covers`, an `always` or `never` row, with `permit` | `run.ts:94-106`; lists closed in the check (`:40-52`) |
| Support sign-in, preview, portal visitor | `run.ts:88-92` |
| Caches between users or tenants | none holds a user's data: people by tenant, names only, 30 s (`packages/server/src/notifications/people.ts:35`, `75-89`); triggers and configuration by tenant; `find.ts:62` and `run.ts:58` hold the rows and the contract only; `permit.ts`, `decide.ts`, `resolve.ts` keep nothing |
| 200 a day raced | one upsert, see H9 |
| Value through the card | drawn with the caller's rights at the call, hidden or read-only field: `hidden` (`rules/records.ts:60-97`, `card.ts:267-296`); control and direction characters shown as escapes (`names.ts:77-90`) |
| Value through a validation error or a log | `run.ts:125-136`: path and code only, never the message; but see H4 |

## Could not be read (no caller yet)

That the permit request holds no data; that `typed` comes from the browser for typed and spoken text only; that a
used entry and the count of the turn are stored with the turn under the lease; that `decide` gets `reacts` for the
same type, event and fields as the save. These are TAS1's, with H1 and H9 as the two things this step leaves it to trip over.
