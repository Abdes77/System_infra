# The condition editor: the interface TUI02 builds and TUI04 and TUI05 use

Built by TUI02S02a (types, cases, tests), TUI02S02b (pure functions) and TUI02S03 (components). Names and shapes here are binding; a step that must differ says so
under "Deviations". Everything lies in `packages/builder/src/condition/`. `packages/builder/package.json` gets two entries: `"./condition": "./src/condition/index.ts"`
(everything) and `"./condition/words": "./src/condition/words-entry.ts"` (types, `treeOf`, `treeOfLines`, `idsIn`, `mayReachAll`, `sentenceOf`, `ConditionWords`), so that the client's access page shows a
condition without loading the editor: the second never reaches `react-querybuilder`. `src/index.tsx` exports the first too. Nothing in this folder imports `Builder.tsx`, the store, Puck or an API client.

## Types (`types.ts`)

```ts
import type { LocalizedText } from '@erp/i18n';
import type { Expr, Literal } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';

export interface ConditionField {
  id: string;                         // a field id, or the name of a system field ('id', 'ownerId', 'createdAt', …)
  type: FieldTypeKey;                 // system fields: 'ownerId', 'createdBy', 'updatedBy' are 'user'; dates 'dateTime'; 'id' is 'reference'
  name: LocalizedText | string;       // string: already in the reader's language (records:list.system.<id>)
  options?: readonly { id: string; label?: LocalizedText }[] | undefined;
  targetTypeId?: string | undefined;  // reference, multiReference; for 'id' the record type itself
}
export interface ConditionVariable {
  name: string;                       // 'user.orgUnitsBelow', 'user.id', 'now', or a name the caller's own server knows
  kind: 'value' | 'list';             // 'list' stands only as an entry of the right side of `in`; 'value' wherever a value may
  label: string;                      // in the reader's language
  mayBeEmpty: boolean;                // true for the units, the units below, the primary unit and the groups of a person
  fits(field: ConditionField): boolean;
}
export interface ConditionLookups {   // each absent: the editor takes the id as text and says what kind of id it is
  units?: readonly { id: string; label: string; depth: number; archived: boolean }[] | undefined;
  people?: { search(text: string): Promise<readonly { id: string; name: string }[]>; names(ids: readonly string[]): Promise<Readonly<Record<string, string>>> } | undefined;
  recordLabels?: ((typeId: string, ids: readonly string[]) => Promise<Readonly<Record<string, string>>>) | undefined;
}

export interface Line { field: string; operator: string; value?: unknown }       // react-querybuilder's rule
export interface Lines { combinator: 'and' | 'or'; not?: boolean; rules: (Line | Lines)[] }

export type ConditionChange =
  | { status: 'complete'; value: Expr }    // every line complete, accepted by `check`
  | { status: 'empty' }                    // no line at all: the caller decides what that means
  | { status: 'incomplete'; open: number }; // `open` lines are not finished: nothing may be stored

export type WordsValue = { value: Literal | null } | { var: string } | { field: string };
export type WordsNode =
  | { kind: 'all' | 'any'; items: WordsNode[] }   // and, or; an empty 'any' reads "never", an empty 'all' "always"
  | { kind: 'not'; item: WordsNode }
  | { kind: 'line'; field: string | null; op: string; values: WordsValue[] | null }
  | { kind: 'unknown' };                          // a condition nobody here can read: "a condition this page does not know"

/** Every name the words may use. An id that has none is said in a neutral sentence; no raw id is ever shown. */
export interface ConditionNames {
  fields: Readonly<Record<string, { name: string; type: FieldTypeKey; targetTypeId?: string; options?: Readonly<Record<string, string>> }>>;
  variables: Readonly<Record<string, string>>;    // variable name to its words
  units?: Readonly<Record<string, string>>;
  people?: Readonly<Record<string, string>>;
  records?: Readonly<Record<string, string>>;     // record id to its label, all types together
}
/** What to look up for a condition before it is shown. */
export interface ConditionIds { units: string[]; people: string[]; records: Record<string, string[]> /* by record type */ }
```

**The one safety rule.** An unfinished line is never left out silently, and a caller that gives rights is never handed a partial condition: `ConditionChange` has no member for it. Such a caller treats `empty` and `incomplete` as "not
stored": what is stored stays, and publishing waits (`store.setInvalid`). Only `ExprEditor`, the filter of a block, leaves an unfinished line out; it does so itself, with `queryToExpr` of `forms/expr-rules.ts` as today.

## Pure functions (`model.ts`, `words.ts`; no React, no I/O)

- **The language** (since the merge of main 5067f0a71): `toLines`, `fromLines` and `sentenceOf` have a last argument `lang = 'en'`, the reader's language. It decides the decimal sign of amounts, and an amount with two readings is said under the lines. The components pass it themselves; a caller of the functions gives it.
- `toLines(expr: unknown, fields: readonly ConditionField[], variables: readonly ConditionVariable[], lang?: string): Lines | null`. `null`: the lines cannot show it. It answers only when `fromLines` gives the same expression again (deep equal, the order of members free).
- `fromLines(lines: Lines, fields: readonly ConditionField[], variables: readonly ConditionVariable[], lang?: string): ConditionChange`. The conversions of values (`literalOf`, `rawOf` of `forms/expr-rules.ts`) are reused, not copied. New beside them: the operator `in` with several values and with variables,
  a value variable as the right side of `eq`, `lt`, `lte`, `gt`, `gte`, and the system fields.
- `roleVariables(t: (key: string) => string): ConditionVariable[]`: `user.id`, `now`, and every entry of `ROLE_VARIABLES` except `user.groups`, which no field type can hold (a stored one is shown in words). `user.orgUnits`, `user.orgUnitsBelow`, `user.primaryOrgUnit` fit fields of type
  `orgUnit`; `user.id` and `user.colleagues` fit `user` fields and `ownerId`, `createdBy`, `updatedBy`; `now` fits `dateTime`.
- **Where a list variable may stand:** only as an entry of the right side of `in`. `hasAny` and `hasAll` refuse it (`expandList` in `packages/permissions/src/vars.ts`, `misplaced_variable`; permissions.md §1.5), and so does every comparison.
- **"Is not" and people without a unit.** With an empty list or no primary unit `ne` and a negated group become true, so the rule reaches every record. The editor therefore never offers `ne` with a variable that `mayBeEmpty` (a stored one is `null` from `toLines`, so it is kept and shown in words), and
  `mayReachAll(node: WordsNode, variables): boolean` answers true for a tree in which such a variable stands under `ne` or under an odd number of `not`. Editor and words then say "Somebody without a unit reaches every record with this."
- `treeOf(expr: unknown): WordsNode`: any stored condition, also one the lines cannot show; what `parseRoleCondition` and `parseExpr` both refuse is `{ kind: 'unknown' }`, never an exception.
- `treeOfLines(lines: readonly { path: string; field: string | null; op: string; values: WordsValue[] | null }[]): WordsNode`: from the `path` of `access.explain` (`or.1.not.and.0`). It cannot know of parts without a comparison; the server's `condition` (TUI02S10) says when there are such.
- `idsIn(node: WordsNode, fields: ConditionNames['fields']): ConditionIds`: which unit, person and record ids the literals of a tree hold, by the type of the field they stand beside.
- `sentenceOf(node: WordsNode, names: ConditionNames, t: (key: string, values?: Record<string, unknown>) => string, lang?: string): string`: one sentence for a summary or an `aria-label` ("Branch is one of my units and the units below").
  - `field: null` with `values: null`: "a field you cannot see". `{ value: null }`: "a record you cannot see".
  - An id without a name: "a unit that is not here any more", "a person who is not here any more", "a record that cannot be named", "a field that is not here any more", by the field's type. **No sentence ever holds a raw id.**

## Components

```ts
export interface ConditionEditorProps {
  value: Expr | undefined;
  onChange(change: ConditionChange): void;
  fields: readonly ConditionField[];
  variables?: readonly ConditionVariable[];      // default: none
  lookups?: ConditionLookups;                    // default: {}
  check?(raw: unknown): void;                    // throws for what the caller's server refuses; default parseExpr
  names: ConditionNames;
  label: string;
  readOnly?: boolean;                            // words only
  errors?: readonly string[];
}
export interface ConditionLinesProps {           // the lines alone: ConditionEditor and ExprEditor share this part
  lines: Lines; onLines(lines: Lines): void;
  fields: readonly ConditionField[]; variables?: readonly ConditionVariable[]; lookups?: ConditionLookups; label: string;
}
export interface ConditionWordsProps {
  node: WordsNode; names: ConditionNames;
  mark?(line: Extract<WordsNode, { kind: 'line' }>): string | null;   // words the caller adds behind a line
}
```

- `ConditionEditor` has three views, chosen when a value arrives from outside, never while the person types: **lines**; **kept** (the lines cannot show it): the condition in words, "This condition was made elsewhere and cannot be shown as lines. It stays as it is until you replace it.", the buttons "Edit as text" and
  "Replace"; **text** (JSON), which hands on only what `check` accepts, else `incomplete`. `kept` emits nothing until the person acts. Roles pass `parseRoleCondition` as `check` for its refusal only: its answer holds stand-in ids and is never stored.
- Value inputs by field type: unit select (indented, archived marked), people search, options, date, number, money, yes or no; for `in` several of them and the list variables. Keyboard: every control in reading order, "Add condition", "Add group", remove buttons with the line's sentence as name; after a removal the
  focus goes to the next line or to "Add condition". A `role="status"` line says how many lines are unfinished. At 390 px a line's controls stand under each other. `react-querybuilder` stays the engine (rule 14).
- `ConditionWords`: nested lists, the note of `mayReachAll` when it applies.
- `ExprEditor` keeps its props, its texts, its text view that opens at once (`[data-slot="expr-json-notice"]` with the open `textarea`) and its tests; it draws its lines with `ConditionLines` and its own state otherwise. So filters look the same as conditions, and no caller of `ConditionEditor` can receive a partial one.

## Cases (`packages/builder/test/condition/cases.ts`, written by TUI02S02a, protected afterwards)

- `KEPT_CASES: { name: string; fields: ConditionField[]; when: unknown; shown: 'lines' | 'kept' }[]`, at least 40 conditions.
- `KEPT_RULES: { name: string; rule: unknown }[]`, at least 12 whole action rules (links with an `action`, which came later, stand in `KEPT_LINK_RULES` of `test/roles-editor/link-rules.ts`, TUI02S07a): `{ allow: false }`, `{ allow: false, when }`, `when` with `via`, `via` with 20 fields, every reach, a named action.
- `OPEN_CASES: { name: string; fields: ConditionField[]; lines: Lines }[]`, at least 25 unfinished ones.
- `REFUSED_CASES: { name: string; when: unknown }[]`, at least 12 that `parseRoleCondition` refuses: a list variable in `hasAny`, `hasAll`, `eq`, on the left; an unknown `user.*` name; too deep.

Texts: namespace `builder`, keys `condition.*`. Operators reuse `records:list.op.*`.
