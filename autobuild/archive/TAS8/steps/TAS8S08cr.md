# TAS8S08cr · The permit: only what the user's own words hold

## Outcome

With asking switched off the danger is text in data. The permit is the list of changes the user's **own message** names literally. Track TAS1 will ask a model to point at the pieces of the message; the code of this step checks every piece, and the model's word counts for nothing beyond pointing. In doubt the change is dropped, and a dropped change is asked.

**`packages/server/src/assistant/permit.ts`** (pure)

```ts
export const PermitAnswer = z.object({ changes: z.array(z.object({ kind: z.enum(['create', 'update']), type: z.string().optional(), record: z.string().optional(),
  values: z.array(z.object({ field: z.string(), piece: z.string() })) })).max(10) });
export type NameResult = { kind: 'none' } | { kind: 'one'; id: string } | { kind: 'unclear' };
export const nameKey = (of: string /* type id or 'person' */, name: string) => string;                 // names are looked up by type (or person) plus name
export function namesIn(answer, opts): { of: string; name: string }[];                                   // what the caller resolves first
export function readPermit(answer, opts: { typed: string[]; place: { typeId?: string; recordId?: string }; schema: PermitSchema; names: ReadonlyMap<string, NameResult> }): Permit | null;
```

`typed` are the parts of **this** message the user typed or spoke. `PermitSchema` holds the types the user may **read**, each with id, names in every language, whether they may create and update it, and its writable fields (id, names, type, options, target type). One bad piece drops its whole change, never the field alone; without a change left: null.

1. No `typed` part, or more than 1,000 characters in all: null. Every piece (type, record name, value) stands literally in **one** typed part, as whole words: "Bo" is not in "Bosch".
2. **The type.** A `type` the model gives must stand literally in the message and be a name of one type; else the change is dropped. A create needs it. An **update without a type** ("set Acme's status to Lost", the design's example) is good only when the record's name is `one` in exactly one of **all types the user may read** and `none` in every other, and that
   type may be updated (whether this very record may be is checked by the store when it saves). Any `unclear`, any missing answer in any of these types: dropped. Dropped too when the message holds a name of a type (any language) that the model left out or that is not the type of the record found.
3. **The record.** Exactly one readable record whose label is equal to the name (case and outer spaces aside). `record: 'this'` is the open record, and is accepted only when a word for "this" (catalog list `assistant:words.this`) stands in a typed part, or when every word of the typed parts is accounted for: it belongs to a piece, a name of the type or field used, or the catalog list
   `assistant:words.filler`. A word left over could be another record's name, so the change is dropped: with Bosch open, "set Acme's status to Lost" and an answer that says `this` changes nothing.
4. **Values.** A field is one of the type's writable fields, named once. A value parses in exactly one way, else dropped: text and long text as they stand; a choice by the label of exactly one option; a reference or person by a name that is `one`; a date only as `YYYY-MM-DD`; email, URL and telephone as `normalizeValue` of `@erp/records/model` accepts them; every other type: dropped.
5. **Numbers and money** have one reading or none. The piece must not touch, in the message, a digit, a sign, a separator (`.`, `,`, `'`), a percent sign, a letter or unit, nor another group of digits across a space ("5" is not in "50", "-5", "5.5", "5,000", "5%", "5kg", "5 000", "12 5"). "1,000" and "1.000" have two readings: dropped. An amount without a currency (code or an
   unambiguous sign; `$` and `kr` are not) is dropped; minor units by `currencyDigits` of `@erp/money`, more decimals than the currency has: dropped.

**`assistant/resolve.ts`**: `resolveName(ctx, typeId, name): Promise<NameResult>` through the caller's own store: `ctx.store.list({ typeId, filter: { v: 1, root: { op: 'contains', left: { field: labelFieldId }, right: { value: name } } }, limit: 51 })` (`contains`, because long text has no `eq`; it ignores case), then equal labels are counted in code. More than 50 rows,
a next page, two equal labels, a name over 200 characters, or any error: `unclear`. A type without a label field or with a hidden one: `none`, for its records have no name the user could have typed. `resolvePerson(ctx, name)`: `listPeople` with the name as query and `limit: 20`; 20 rows, or a name longer than its query limit: `unclear` (the list is cut there). `resolveNames(ctx, wanted)` fills the map, at most 200 pairs, more: `unclear`.

## Read

- `packages/server/src/assistant/rules/types.ts` (`Permit`), `assistant/text.ts` and `locales/en.json`; `packages/records/src/model/values.ts` (`normalizeValue`), `packages/records/src/contract.ts` (`ListQuery`, `Expr`, `labelFieldId`, `TypePolicy`)
- `packages/server/src/notifications/people.ts` lines 9 to 117; `packages/money/src/currencies.ts` (`currencyDigits`, `isCurrency`); `packages/server/test/assistant/support.ts`

## Rules

- Builder rule 14 (`autobuild/RULES.md`): before writing a generic piece, look for an installed package, then
  the npm registry, then GitHub. Only MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL code (MPL-2.0
  for development tools). A copied file gets its row in `THIRD_PARTY.md`; nothing from n8n or the projects of
  `docs/SPEC.md` section 4. One short search; the report says what was looked at and what was used.
  (Here: parsing of numbers and amounts. A lenient parser is the wrong tool: say what was looked at.)
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/{permit,resolve}.ts`, `assistant/index.ts` (exports), both catalogs (keep them equal, `pnpm i18n:test-language`), `packages/server/test/assistant/{permit,resolve}.test.ts`; `docs/DECISIONS.md` (one line: how rule 2 reads design D6, whose rule 1 and whose example differ)

## Do not change

- `decide.ts`, `decide-*.ts`, `rules/**`; frozen files.

## Tests to write

- One case for every sentence and every example of points 1 to 5, each beside its nearest good case; a piece across two typed parts; 1,000 and 1,001 characters; a type name in Swedish; two types that share a record name; a type the user may read but not update; the message names type A and the record found is of type B; the Acme and Bosch case, and "set status to Lost" with a record open (saved).
- `resolve`: one, none, two with the same label, "Bo" with only "Bosch", 50 and 51 rows, a hidden label field, a record the role cannot read, a store that throws, a person with 19 and 20 matches.

## Done when

- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes
- the report has a table: each sentence of points 1 to 5 and the name of its test
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S08cr.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S08cr.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Try to make a permit wider than the message: Unicode look-alikes and combining characters, a zero-width space inside a word, a name that is also a field's name, digits of another script, a value that is also a name of a type, two changes that share a piece, an answer with 10 changes and one piece. A drop is never a bug in safety; a permit that holds more than the words is.

## Out of scope

- The model's request and its prompt, storing the permit, saving (TAS1).
