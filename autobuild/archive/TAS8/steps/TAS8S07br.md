# TAS8S07br · The card the user confirms

## Outcome

What the user confirms is drawn by the server from the stored input, never from the model's words, so planted text cannot dress up a deletion as a rename. In `packages/server/src/assistant/card.ts`:

```ts
export type ActionCard = { kind: 'card'; path: string; titleKey: string; rows: CardRow[] } | { kind: 'hidden' };
export async function cardOf(ctx: TenantContext, path: string, input: unknown): Promise<ActionCard>;
export function statementOf(card: ActionCard, lang: string): string | null;
```

- `titleKey` is `assistant:actions.<path>`. `CardRow` (in `rules/types.ts`) has `label` (a language map, for names of types and fields) or `labelKey` (catalog, `assistant:card.*`), `value`, `old?`, `type?` (the field type, so a screen can format it).
- Names of types, fields, options and records are read through the caller's own configuration and store **at the moment of the call**. A card is never stored or cached.
- `records.create`, `.update`, `.remove` have their own `card` in `rules/records.ts`: the type, the record's name, then every field of `values` with label and new value, and for an update the value the caller reads now as `old`. References and people by name (`store.labels`, `listPeople` with `ids`), choices by their label.
- Every other row: one row per member of the input, by its name. **A member the row does not know is shown with its name and value, never left out** (`used` of `CardOf` says what the row's own function showed; `cardOf` adds the rest itself, so a forgetful row cannot hide one). `commandId` and `expectedVersion` may be in `used` without a
  row: they say nothing a person can judge.
- **A bare id is no name.** A member that is the id of something (record, member, role, connection, workflow, unit, group, portal user, fact, channel, draft …) is shown by what the caller calls it, read with the caller's rights through the group's own `list` or `get` function (a shared `namedBy` helper, not a query of your own). An id that cannot be
  resolved gives `{ kind: 'hidden' }`: nobody can judge it. Ids that name nothing a person knows (a slot, a run, an output) stand in a short list `IDS_SHOWN` with a reason each.
- An input that names a type the caller cannot read, a field hidden from them (`ctx.policy`, the type's `hidden`) or unknown, or a record that can no longer be read, gives `{ kind: 'hidden' }`, without saying which.
- Values are data: control and bidirectional override characters are shown as visible escapes; nothing is cut on a card.
- `statementOf(card, lang)`: one sentence from the server's catalog (`assistant:statement.*`): action, record, each field with its new value ("To be saved: Deal, Acme: stage Lost."); values in the user's language (`Intl`); a line break in a value becomes a visible mark; `null` for `hidden` and above 400 characters (a cut sentence would confirm something unseen).

## Read

- `packages/server/src/assistant/rules/{types,registry,records}.ts`, `assistant/{run,text}.ts`; `packages/server/test/assistant/support.ts`
- `packages/records/src/contract.ts` (`RecordStore`, `TypePolicy`, `labelFieldId`), `packages/server/src/notifications/people.ts`
- `packages/print/src/format.ts` (`@erp/print/format`) before writing any formatter of values; the handler of a group when its ids need a name

## Rules

- Builder rule 14 (`autobuild/RULES.md`): before writing a generic piece, look for an installed package, then
  the npm registry, then GitHub. Only MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL code (MPL-2.0
  for development tools). A copied file gets its row in `THIRD_PARTY.md`; nothing from n8n or the projects of
  `docs/SPEC.md` section 4. One short search; the report says what was looked at and what was used.
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/card.ts`, `assistant/index.ts` (exports), `card` in `rules/*.ts`, both catalogs (keep them equal, `pnpm i18n:test-language`), `packages/server/test/assistant/card.test.ts`

## Do not change

- Class, `about`, `repeat`, `grounds` of a row; `test/isolation/**`, `test/isolation-inputs/**`; frozen files.

## Tests to write

- Create and update of a deal; a role with a hidden field (`limited` of `crmWorkspace` never sees the amount): `hidden`, also when it is one field of several; an unknown field; an unreadable type; a record deleted meanwhile; a role taken away between two calls changes the second card.
- **Every** `write` and `always` row gives a card for its isolation input that names each member, and **no value on it is a bare UUID** except those of `IDS_SHOWN`; an id of another tenant or of nothing gives `hidden`.
- An unknown member stays visible, for a row with its own card and for one without; a record whose name holds U+202E or a line break cannot change the sentence's shape.
- `statementOf`: create, update, 400 and 401 characters, `hidden`, a language without a catalog.

## Done when

- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes; `card.test.ts` builds one world only
- the report has the list `IDS_SHOWN` with its reasons
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S07br.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S07br.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Look for a card that leaves something out or shows a value the caller cannot read (a name read with more rights than the caller's), for text from data that could pass as the card's own words, for a card kept between two calls, and for an id in `IDS_SHOWN` that a person would need to know.

## Out of scope

- Storing a proposal, confirming, showing a card (tracks TAS1, TAS7); `decide`.
