# TUP2S01 · What an own field is, and its values by type

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S02, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S01.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Types:` (the twelve, with the accepted and refused forms you tested), `Moved:` (the text check, its callers). `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

`@erp/records/model` knows the twelve types an own field can have, judges label, options and values, and turns an own field into the `FieldDef` that `normalizeValue` takes. Pure code, safe for the browser, no database.

## Read

- autobuild/SPEC.md, Q47.201 with its lines "Plan:"; docs/design/part-47.md section 9, row 12
- packages/records/src/contract.ts (`FieldDef`, `ChoiceOption`, `FieldValue`, `ValueIssueCode`, `NormalizeResult`, `FIELD_TYPES`), packages/records/src/model/values.ts (whole), packages/records/src/model/index.ts
- packages/server/src/storable-text.ts and its **seven** importers under packages/server/src: share/screen-types.ts, experiments/unit-name.ts, experiments/moves.ts, procedures/api-keys.ts, procedures/portal-links.ts, offline/devices.ts, offline/settings.ts (`grep -rn storable-text packages apps` says whether one was added); packages/db/src/id.ts (`newId`)
- packages/records/test/model (the form of a test here)

## Owns

- packages/records/src/model/personal-field.ts (new), packages/records/src/model/storable-text.ts (new), their exports in packages/records/src/model/index.ts
- packages/server/src/storable-text.ts: only its body becomes `export { unstorableText } from '@erp/records/model';` (one rule, one place; its seven importers stay as they are)
- packages/records/test/model/personal-field.test.ts (new); in the tests of the seven importers named under "Done when" a missing case, no other change; docs/DECISIONS.md: a new heading `## Final build, track TUP2` at the end and lines `- TUP2S01: ...`

## Interfaces (final: the steps behind this one import them)

```ts
export const PERSONAL_FIELD_TYPES = ['text','longText','number','money','date','dateTime','boolean','choice','multiChoice','email','phone','url'] as const;
export type PersonalFieldType = (typeof PERSONAL_FIELD_TYPES)[number];
export const PERSONAL_LABEL_MAX = 80;   // characters (code points)
export const PERSONAL_OPTIONS_MAX = 50;
export interface PersonalOption { id: string; label: string }
export interface PersonalField { id: string; typeId: string; label: string; type: PersonalFieldType; options: PersonalOption[]; position: number }
export function isPersonalFieldType(type: unknown): type is PersonalFieldType;
/** The label as it is kept, or the code of what is wrong with it. */
export function personalLabel(input: unknown): { ok: true; value: string } | { ok: false; code: 'required' | 'too_long' | 'invalid_format' };
export function toFieldDef(field: Pick<PersonalField, 'id' | 'type' | 'options'>): FieldDef;
export function normalizePersonalValue(field: Pick<PersonalField, 'id' | 'type' | 'options'>, input: unknown): NormalizeResult;
/** What of a stored value may be shown: a taken-away option is left out; nothing left: `null`. */
export function shownPersonalValue(field: Pick<PersonalField, 'type' | 'options'>, stored: FieldValue): FieldValue | null;
```

- `personalLabel`: leading and trailing white space off; nothing left to see (also only invisible or control characters): `required`; more than 80 code points: `too_long`; line breaks, control characters or `unstorableText`: `invalid_format`. Markup stays the text it is: `<b>x</b>` is kept letter by letter (attack 12). It serves option labels too.
- `toFieldDef`: `key` is a constant that matches `^[a-z][a-z0-9_]{0,39}$` (nothing reads it); **never** `required`, `indexed`, `unique`, `column`, `computed`, `defaultValue`, `autoNumber` or `targetTypeId`; `options` only for `choice` and `multiChoice`, as `{ id }`. A type outside the twelve throws a `TypeError` that names the type and no value.
- `normalizePersonalValue`: `normalizeValue(toFieldDef(field), input)`, then every text in the result must pass `unstorableText` (`jsonb` refuses `\u0000` and half a surrogate pair, `normalizeValue` does not): else `{ ok: false, code: 'invalid_format' }`. No rule of a type is written a second time here.
- The number limits (30 a type, 100 a user) are `PERSONAL_LIMITS` of `@erp/config`, which this package cannot import; they come with TUP2S03.

Tests, titles `own field <n>: ...`, at least 26: one case for each of the twelve types with accepted and refused forms (`url`: `https://` and `http://` pass; `javascript:`, `data:`, `file:`, `JaVaScRiPt:`, one with leading white space and one without a scheme are refused exactly as an ordinary `url` field refuses them, compared in the same case with an ordinary `FieldDef`); `null` and the empty text; NUL and a lone surrogate in `text`, `longText` and `url`; an option of another field; `shownPersonalValue` for a taken-away option in `choice` and `multiChoice`; labels at 80 and 81 code points, with an emoji as one; markup kept; the members `toFieldDef` must never set, checked by `Object.keys`; each of the other field types of `FIELD_TYPE_KEYS` refused, taken from that list so that a new type is judged too.

## Done when

- `pnpm test packages/records/test/model packages/server/test/share/share.test.ts packages/server/test/share/store.test.ts packages/server/test/share/mail.test.ts packages/server/test/experiments/units.test.ts packages/server/test/experiments/tenant-units.test.ts packages/server/test/api-keys/format.test.ts packages/server/test/api-keys/credentials.test.ts packages/server/test/offline/harden.test.ts packages/server/test/offline/devices.test.ts packages/server/test/offline/settings.test.ts packages/server/test/procedures/portal-links.test.ts packages/server/test/portal/link-attacks.test.ts` passes (the tests of the seven importers, in one call); `own field` has at least 26 cases
- each of the seven importers has a case there that sends NUL or half a surrogate pair and expects the refusal; where one has none, add it (`Moved:` names the case for each)
- `node tools/checks/run.mjs` finds nothing new (part of check), and `@erp/records/model` still builds for the browser (`pnpm --filter @erp/client build` is not needed: typecheck and the check of package borders say it)
- typecheck, then lint, then check pass
- the report has the lines named in the gate note

## What must not change

`normalizeValue`, `validateValues`, `FIELD_TYPES`, contract.ts, anything under packages/records/src/store, any frozen test.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S01.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `unstorableText` left out of `normalizePersonalValue`; the label counted in UTF-16 units; `toFieldDef` with `required: true`; `shownPersonalValue` that answers the stored value; `reference` added to the twelve.
Read besides: is any rule of a type repeated instead of asked of `normalizeValue`? Do the seven importers of the moved text check behave as before? Let it answer `false` always: a test of each must go red.

## Out of scope

- Tables, procedures, limits per user, a language map for labels (the label is the user's own text in one language), drawing anything.
