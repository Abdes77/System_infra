# The formula language

The language of computed fields, validation rules, display conditions and workflow values
(`@erp/formula`, design part 7 section 4.3). This document and the examples in
`packages/formula/test/corpus/*.json` are its specification. Every example runs as a test;
the corpus only grows.

## Status and how to read this document

- Once T07BS03 has added the function examples and their checks, this document, the corpus
  files, `test/envs.json`, `test/corpus-format.ts` and `test/corpus-shape.test.ts` are not
  edited by implementing steps. A wrong expectation is corrected only through `test/corpus-corrections.json`
  (section "Corrections"), which a reviewer confirms against the heading it cites.
- Positions are offsets in the formula text counted in UTF-16 code units (JavaScript string
  indexes); `to` is exclusive.
- "Empty" is the empty value (`null` in the value model): a field without a value, `BLANK`,
  the empty text `""` and the empty list.
- Where this document says "the first", it means the first from the start of the text.

## Entries

| Entry | Exports |
| --- | --- |
| `@erp/formula` | types `Node`, `Plan`, `FType`, `FValue`, `Need`, `TypeEnv`, `FieldInfo`, `EvalContext`, `EvalResult`, `FormulaIssue`, `CheckOptions`, `FunctionDef`; `FORMULA_LIMITS`, `FORMULA_ISSUE_CODES`, `FORMULA_ERROR_CODES`, `FORMULA_BIN_OPS`, `FORMULA_UN_OPS`; `rollupKey` |
| `@erp/formula/parse` | `parseFormula(src)`: `{ ok: true, ast }` or `{ ok: false, issues }` with one issue; never throws |
| `@erp/formula/check` | `checkFormula(ast, env, opts?)`: `{ ok: true, plan }` or `{ ok: false, issues }` with one issue |
| `@erp/formula/eval` | `evaluatePlan(plan, ctx)`: `{ value, error? }`; never throws for a value error |
| `@erp/formula/print` | `printFormula(ast, names?)`: text that parses back to the same tree |
| `@erp/formula/expr` | `toExpr(plan)`: a version 1 condition (records.md section 4) or `not_filterable` |
| `@erp/formula/functions` | `defineFunction(def)`, `functionList()` |

Only `/parse` loads the parser library. The browser evaluates plans it receives from the
server and never parses, except in the builder's editor.

## Grammar

### Characters, positions and white space

- Spaces, tabs and line breaks may stand between any two tokens and at both ends of the text.
  They never matter except inside a text literal and between a function name and its `(`.
- A character outside the basic plane (two UTF-16 code units) counts as two positions.

### Tokens

| Token | Form | Notes |
| --- | --- | --- |
| number | `[0-9]+(\.[0-9]+)?` | `12`, `12.5`, `007`; no sign, no exponent, no leading or trailing dot |
| text | `"` any characters `"` | `""` inside a text is one quote; a text may hold line breaks; there is no other escape (`\` is an ordinary character) |
| word | `[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*` | one token, dots included; classified below |
| operators | `=` `<>` `<` `<=` `>` `>=` `&` `+` `-` `*` `/` | `<>`, `<=`, `>=` are single tokens |
| punctuation | `(` `)` `,` | |

Anything else (`!`, `'`, `@`, `^`, `%`, `;`, `{`, a lone `.`, an emoji outside a text, an
unterminated text) starts no token: that character is itself an unexpected token (section
"Issue codes and positions"). `1e3` is the number `1` followed by the word `e3`; `.5` starts
with a character that starts no token.

### Words: names, keywords and function names

A word is classified in this order:

1. Directly followed by `(` (no space): a function name. It must match `[A-Z][A-Z0-9_]*`;
   otherwise the word is a syntax error (`Sum(1)`). A lower-case word followed by `(` is a
   name and the `(` is then unexpected (`sum(1)`). This holds for every upper-case word:
   `AND(`, `OR(`, `NOT(` are calls of the functions `AND`, `OR`, `NOT`; `TRUE()`, `BLANK()`
   are calls of functions that do not exist (`unknown_function`).
2. `TRUE`, `FALSE`, `BLANK`, `AND`, `OR`, `NOT`, `WHERE` exactly: keywords. Keywords are upper
   case only; `true`, `blank`, `where`, `and` are names.
3. Every segment matches `[a-z_][a-z0-9_]*`: a name; with dots, a dotted name
   (`customer.region.name`). A dot joins segments with no space on either side.
4. Anything else is a syntax error covering the whole word: mixed case (`Title`,
   `customer.Name`), an upper-case word that is not a keyword and not followed by `(`
   (`ABC`, `SUM (1)`), a keyword with a dot (`TRUE.x`).

`__proto__`, `constructor` and every other lower-case word are ordinary names; they resolve
only through the environment (section "Names").

### Expressions and precedence

From weakest to strongest; binary operators are left-associative:

| Level | Operators | Form |
| --- | --- | --- |
| 1 | `OR` | `a OR b OR c` is `(a OR b) OR c` |
| 2 | `AND` | |
| 3 | `NOT` (prefix, may repeat) | `NOT a = b` is `NOT (a = b)` |
| 4 | comparison `=` `<>` `<` `<=` `>` `>=` | `1 < 2 = TRUE` is `(1 < 2) = TRUE` |
| 5 | `&` | `1 + 2 & 3` is `"33"` |
| 6 | `+` `-` | `10 - 4 - 3` is `3` |
| 7 | `*` `/` | |
| 8 | unary `-` (prefix, may repeat) | `-2 * 3` is `(-2) * 3`; `2 * -3` is allowed |
| 9 | operand | number, text, `TRUE`, `FALSE`, `BLANK`, name, call, `( expression )` |

- An operand of a comparison, `&`, `+`, `-`, `*`, `/` cannot start with `NOT`:
  `TRUE = NOT FALSE` is a syntax error at `NOT`; write `TRUE = (NOT FALSE)`.
- There is no unary `+`, no `^`, no `%`, no `!=`, no `==`.
- `NOT (x)` (with a space) is the operator `NOT` over `(x)`; `NOT(x)` is the function `NOT`.
  Alone they give the same value. Grouping differs: `NOT(a) = b` compares the call's result
  with `b`, while `NOT (a) = b` negates `(a) = b`.
- In operator position `AND(` and `OR(` are function names, so `a AND(b)` is a syntax error at
  `AND`; write `a AND (b)`.

### Calls and WHERE

- A call is a function name, `(`, zero or more arguments separated by `,`, and `)`. An empty
  argument (`FOO(1,,2)`, `FOO(,1)`, `FOO(1,)`) is a syntax error at the token that follows the
  missing argument.
- The first argument of a call may be followed by `WHERE` and a condition:
  `COUNT(task WHERE status = "Open")`. The tree keeps it as `call.where`. `WHERE` anywhere
  else (outside a call, after a later argument, a second `WHERE`, after the `)`) is a syntax
  error at that `WHERE`.
- A call whose function is unknown is still parsed; the checker reports `unknown_function`.

## The tree

A tree is JSON. Every node carries `at: [from, to]`, the text it was parsed from without
enclosing parentheses (parentheses make no node).

- `{ k: 'num', v }` with `v` the literal text (`'12.50'`); `{ k: 'text', v }` with quotes
  removed and `""` made one quote; `{ k: 'bool', v }`; `{ k: 'blank' }`.
- `{ k: 'name', path }` before checking (`customer.country` is `['customer', 'country']`).
- `{ k: 'un', op: '-' | 'not', a }`; `{ k: 'bin', op, l, r }` with `op` one of `or`, `and`,
  `=`, `<>`, `<`, `<=`, `>`, `>=`, `&`, `+`, `-`, `*`, `/`.
- `{ k: 'call', fn, args, where? }`.
- After checking: `{ k: 'field', id, via? }` (`via`: the reference field ids walked first, at
  most two); `{ k: 'var', name, fieldId? }`; `{ k: 'option', fieldId, id }`;
  `{ k: 'rollup', fn, typeId, fieldId, measure?, where? }`.

## Types

`FType` is `'text' | 'number' | 'money' | 'boolean' | 'date' | 'dateTime' | 'duration' |
'user' | { record: typeId } | { choice: fieldId } | { list: FType }`.

### Field types

| Field type (records.md 2.1, part 3) | Formula type |
| --- | --- |
| `text`, `longText`, `email`, `phone`, `url` | `text` |
| `number` | `number` |
| `money` | `money` |
| `boolean` | `boolean` |
| `date` | `date` |
| `dateTime` | `dateTime` |
| `choice` | `{ choice: fieldId }` |
| `multiChoice` | `{ list: { choice: fieldId } }` |
| `reference` | `{ record: targetTypeId }` |
| `user` | `user` |
| `multiReference` | `{ list: { record: targetTypeId } }` |
| `attachment` | not usable: `not_allowed_here` |

`duration` is never a field type; it comes from date and date-time arithmetic and from `DAYS`,
`HOURS`, `MINUTES`.

### BLANK

`BLANK` is the empty value and takes the type its place demands:

- With an expected result type (`expect`) and nothing else to go by, that type.
- As an operand: the type of the other operand when the operator has a rule for two operands
  of that type; otherwise the first rule of the operator (in the order of the tables in
  "Operators") that has the other operand's type on its side. `budget * BLANK` is money (money
  `*` number); `close_date - BLANK` is a duration (date `-` date).
- Two `BLANK` operands: the operator's first rule (`BLANK * BLANK` is a number; `&` gives text;
  comparisons give a boolean).
- In a branch of `IF`, `IFS`, `SWITCH`, `IFBLANK`: the type of the other branches.
- Alone, with nothing to go by: `text`.

## Values and text forms

| Type | Value | Text form (`&`, `CONCAT`, `TEXT`, `PAD`) |
| --- | --- | --- |
| text | a string | itself |
| number | an exact decimal | plain: no exponent, no trailing zeros, `-0` as `0` (`1.50` gives `1.5`) |
| money | `{ amount, currency }` | the plain amount padded with zeros to the currency's digits, a space, the code: `1050.00 EUR`, `1500 JPY`, `1.250 KWD`; more digits are kept (`15.375 EUR`) |
| boolean | `true`, `false` | `TRUE`, `FALSE` |
| date | `YYYY-MM-DD` | the same |
| dateTime | ISO string in UTC | `Date.prototype.toISOString()` form, `2026-03-15T09:00:00.000Z` |
| duration | `{ ms }` (a decimal) | rounded to whole milliseconds (half away from zero), then `[-]H:MM:SS[.fff]`: total hours, two-digit minutes and seconds, milliseconds without trailing zeros: `36:00:00`, `0:00:01.5`, `-36:00:00` |
| user, record | an id | the id |
| choice | an option id | the option id (`LABEL` gives the label) |
| list | an array | the elements' forms joined by `, ` |
| empty | `null` | no text |

- The empty text is the empty value: a literal `""` and every text result `""` are empty, as
  a stored text field never holds `""` (records.md 2.2). An empty list is the empty value.
- Currency digits come from `ctx.currencyDigits(code)`.
- A stored `number` field receives the result rounded to 15 significant digits; a stored
  `money` field whole minor units (the record adapter, design 4.4).

## Names

### Fields and system names

- A field is written by its `key`, which never changes. The system names are `id` (the record,
  `{ record: ownTypeId }`), `owner`, `created_by`, `updated_by` (`user`), `created_at`,
  `updated_at` (`dateTime`). Their field ids are the record store's system names (`id`,
  `ownerId`, `createdBy`, `updatedBy`, `createdAt`, `updatedAt`).
- A name nothing answers is `unknown_name`; the issue's `name` is the first segment that is
  not found.

### Relations

- A dot follows a reference: `customer.country`. At most two references are walked
  (`customer.region.name`; `customer.region.country` reads a reference field two hops away). A
  path that would walk a third reference is `relation_too_deep` (`customer.region.country.name`).
- A segment after a field that is not a reference is `unknown_name` with that segment
  (`title.length`, `customer.name.first`).
- A value through a path is read with `ctx.via(path, fieldId)`; when a reference on the way is
  empty, the value is empty. Reading a path makes the plan `cross`.

### Reverse relations

- The records that point at this record are written as the key of their record type
  (`task`), or `<type key>_by_<field key>` when that type has more than one reference to this
  type (`handover_by_from_deal`, `handover_by_to_deal`); the bare key (`handover`) is then no
  name.
- A reverse relation is a name only as the first argument of a rollup (section "Rollups").
  Anywhere else, alone or as the start of a path, it is `unknown_name`.

### Variables

- A variable is a value variable (`threshold`, a type) or a record variable (`old`, a record
  of a type). Its value comes from `ctx.vars`; a missing value is empty.
- A record variable is used with one field: `old.stage`, `old.updated_at`. Alone (`old`) it is
  `not_allowed_here`; a longer path (`old.customer.name`) is `relation_too_deep`; an unknown
  field is `unknown_name`. Reading a record variable makes the plan `cross`.
- A value variable takes no segment: `threshold.x` is `unknown_name` with `x`.

### Collisions

A one-segment name is looked up in this order, and the first that answers wins: a field key,
a system name, a variable, a reverse type key. So a field named like a variable hides the
variable, and a variable hides a reverse relation of the same key.

### Unusable fields

A field the language cannot use (an attachment, or `FieldInfo.unusable`) is
`not_allowed_here`, also through a path. A field the reader may not see (the adapter's
`hidden`) does not exist: `unknown_name`.

## Choice options

- A text literal compared by `=` or `<>` with a choice value (either side), or given where a
  function takes options (`IN`, `SWITCH`), names an option of that choice field. It matches an
  option whose id or any label (any language) is exactly the text, case included. The tree
  holds `{ k: 'option', fieldId, id }`.
- No option matches: `unknown_option`; two or more options match: `ambiguous_option`. Both
  cover the literal with its quotes. `""` names no option.
- Only a literal names an option: parentheses around it are fine, a joined text
  (`stage = "Won" & ""`) is a text and gives `type_mismatch`.
- A choice compares with `=` and `<>` with an option or a choice of the same field
  (`stage = old.stage`). Joined with `&` it is its option id. `LABEL(stage)` is the `en` label
  (`labels[0]`), or the option id when the option has no label.
- The check of the API and of a publish is given no option labels (`optionLabels` of
  `formulaEnv`), so there only the option id matches, a label is `unknown_option`, and
  `LABEL(stage)` gives the id. Renaming a label therefore changes no formula. The builder inserts
  the id and shows the label beside it.

## Operators

### Arithmetic

| Operator | First operand | Second operand | Result |
| --- | --- | --- | --- |
| `+` | number | number | number |
| `+` | money | money | money (one currency, else `currency_mix`) |
| `+` | date | duration | date |
| `+` | dateTime | duration | dateTime |
| `+` | duration | duration | duration |
| `-` | number | number | number |
| `-` | money | money | money (one currency) |
| `-` | date | date | duration |
| `-` | dateTime | dateTime | duration |
| `-` | date | duration | date |
| `-` | dateTime | duration | dateTime |
| `-` | duration | duration | duration |
| `*` | number | number | number |
| `*` | money | number | money |
| `*` | number | money | money |
| `*` | duration | number | duration |
| `*` | number | duration | duration |
| `/` | number | number | number |
| `/` | money | number | money |
| `/` | money | money | number (one currency) |
| `/` | duration | number | duration |
| unary `-` | number, money or duration | | the same type |

Everything else is `type_mismatch`. Sums, differences and products are exact.

### Division and rounding

- Division keeps 20 decimal places, rounded half away from zero (`2 / 3` is
  `0.66666666666666666667`, `-2 / 3` is `-0.66666666666666666667`). Division by zero is
  `div_zero`.
- Every rounding of the language is half away from zero (`ROUND`, `TEXT` with digits, the
  duration text form, the twentieth place of a division); `ROUNDUP` rounds away from zero,
  `ROUNDDOWN` toward zero. Nothing else rounds; in particular a product is never rounded
  (`0.000000000000000000005 * 1` keeps its 21 places).

### Overflow

A number, a money amount or a duration's milliseconds with absolute value of 10^30 or more is
`overflow`. It is checked on every value a literal, an operator or a function produces, so an
intermediate value overflows even when the result would not
(`1000000000000000 * 1000000000000000 / 10`).

### Comparison

- `=` and `<>` take two operands of one type: text, number, money, boolean, date, dateTime,
  duration, user, a record of one type, a choice of one field (or a choice and an option).
- `<`, `<=`, `>`, `>=` take two operands of one type among text, number, money, date,
  dateTime, duration. Booleans, choices, records, users and lists have no order.
- A date and a date-time are never compared (`type_mismatch`); `DATE(created_at,
  "Europe/Paris")` converts. A number never compares with money or text.
- Numbers compare by value (`1.0 = 1`). Text `=` is exact and case-sensitive; text order is by
  UTF-16 code units, as JavaScript compares strings (`"B" < "a"`). Dates and date-times
  compare chronologically, durations by length.
- Money in two currencies: `=` is false, `<>` true, `<`, `<=`, `>`, `>=` false (records.md
  4.4); a comparison never raises `currency_mix`.
- Comparisons chain left-associatively: `1 < 2 < 3` compares the boolean `1 < 2` by order and
  is `type_mismatch` at `1 < 2`.

### Join (&)

`&` takes any two values, lists included, and gives text: the text forms of both, empty read
as no text. A result `""` is empty. `&` with a list operand reads each element (one step each).

### Logic

`AND`, `OR` take booleans and give a boolean; `NOT` takes a boolean. Empty reads as false. `AND`
and `OR` evaluate their first operand first and stop when it decides: `AND` at false or
empty, `OR` at true; the second operand is then not evaluated (`TRUE OR 1 / 0 > 0` is true).

### Lists

A list (`multiChoice`, `multiReference`) is accepted by `&`, `CONCAT`, `TEXT`, `PAD`
(text forms), `ISBLANK`, `IFBLANK` and the branches of `IF`, `IFS`, `SWITCH` (a list value),
and as the first argument of `IN` (a list of choices). No other operator or function takes a
list: `tags = tags`, `tags + 1` are `type_mismatch` at the list.

### Type issue position

The issue covers the smallest node whose type is wrong. For a binary operator: the first
operand when the operator has no rule with that type in first place; otherwise the second
operand, which does not fit the first. For a unary operator: its operand. For a function: the
argument its type rule names, or the whole call when it names none.

## Empty values

The rules of the condition format (records.md 4.5), so that `toExpr` means what the formula
means:

| Construct | With an empty operand |
| --- | --- |
| `=`, `<`, `<=`, `>`, `>=` | false; two empties are not equal (`BLANK = BLANK` is false) |
| `<>` | exactly `NOT (=)`: true |
| `AND`, `OR`, `NOT`; conditions of `IF`, `IFS` | empty reads as false (`NOT BLANK` is true) |
| `+`, `-`, `*`, `/`, unary `-` | empty, without computing (`quantity / 0` with an empty `quantity` is empty, not `div_zero`) |
| `&`, `CONCAT` | empty reads as no text |
| `SUM`, `MIN`, `MAX`, `AVG` | empties are skipped |
| `CONTAINS`, `STARTSWITH`, `IN` (and `ENDSWITH`) | an empty first argument gives false |
| other functions | empty, unless the function says otherwise |

Zero, `FALSE` and an amount of 0 are values, not empty. An empty boolean field is empty
(`active` alone gives empty), while `NOT active` is true and `active = FALSE` is false.
Operands are evaluated before empty decides, so `BLANK + 1 / 0` is `div_zero`.

## Money

- Money is an exact decimal amount and a currency code. Operations follow the arithmetic
  table; two currencies in `+`, `-`, money `/` money, or across the values of `SUM`, `MIN`,
  `MAX`, `AVG` are `currency_mix`, which refuses a save (design 2.26).
- Money is never rounded implicitly: `unit_price * 1.5` keeps three places. `ROUND(money)`
  rounds to the currency's digits.

### Money rounding

Design 2.26 applies only with `moneyRound: true`, which the record adapter passes for the
purposes `computed` and `default`. With it, a money result must be rounded by construction:

- Rounded parts: a money field (own, through a `via` path, or of a record variable), `BLANK`,
  a call of a `money: 'rounds'` function (`ROUND`, `ROUNDUP`, `ROUNDDOWN`), and a `SUM`, `MIN`
  or `MAX` rollup of money (stored values, already rounded). An `AVG` money rollup is not
  rounded.
- Joins that keep it rounded: `+`, `-` (binary), unary `-`, and the money arguments of a
  `money: 'keeps'` function (`IF` and `IFBLANK` branches, `MIN`, `MAX`, `SUM`).
- Anything else (`*`, `/`, `MONEY(...)`, an `AVG` money rollup) is `money_needs_round`,
  covering the first such node of a depth-first walk from the result through the joins above
  (`budget + unit_price * quantity` covers `unit_price * quantity`).
- Only a money result is checked; a number or boolean result built from money is not.

So design 10.3's line total `quantity * unit_price` is written
`ROUND(quantity * unit_price)` for a stored money field. Without `moneyRound` (rules,
conditions, values) the same formula is accepted.

## Dates, date-times and durations

- A date is a calendar day without zone; a date-time an instant in UTC; a duration a number of
  milliseconds (a decimal; it may be negative or fractional).
- Valid dates are `0001-01-01` to `9999-12-31`, valid date-times from
  `0001-01-01T00:00:00.000Z` to `9999-12-31T23:59:59.999Z`. A result outside is `bad_date`.
- date `-` date is whole days of 86,400,000 ms; date-time `-` date-time is exact.
- date `+`/`-` duration moves the date by the duration's whole days, the part of a day dropped
  toward zero (`+36h` is one day later, `-36h` one day earlier). date-time `+`/`-` duration is
  exact.
- `DAYS(1)` is always 24 hours; clock changes matter only where a function reads local time.

### Time zones

- Local parts of a date-time (`DATE(dt)`, `YEAR`, `HOUR`, ...) use `Intl.DateTimeFormat` with an
  explicit `timeZone`: the function's zone argument, else `ctx.timeZone`. The machine's zone
  never matters. An unknown zone is `bad_date`.
- A local time that does not exist (a spring-forward gap) is read with the offset before the
  change (02:30 becomes 03:30 local); a local time that occurs twice is the earlier instant.
- `TODAY()` is `ctx.today`, the same value the condition format's `today` has; `NOW()` is
  `ctx.now`.

## Functions

### Function rules

- A function is found by exact name in the registry; another name is `unknown_function`
  (covering the name). Each has the catalog key `formula:fn.<NAME>` for the editor.
- A wrong number of arguments is `wrong_arguments` (covering the whole call); an argument of a
  wrong type is `type_mismatch` at that argument.
- "number" means a number argument (not money); "whole" means a number without fraction, else
  `bad_number` at evaluation. "zone" is an IANA zone name as text.
- Unless a function says otherwise, an empty argument gives an empty result (after every
  argument was evaluated), and text parameters take text only.
- Lazy functions (`IF`, `IFS`, `SWITCH`, `AND`, `OR`, `IFBLANK`) evaluate an argument only
  when needed; an argument not evaluated costs no step and raises no error.

### Logic functions

| Function | Meaning |
| --- | --- |
| `IF(condition, then [, else])` | `then` when the condition is true, else `else` (empty without it). Condition boolean, empty is false; `then` and `else` of one type (number and money do not mix). Lazy; money keeps. |
| `IFS(c1, v1 [, c2, v2 ...] [, default])` | the value of the first true condition; with an odd number of arguments the last is the default; none true and no default: empty. At least 2 arguments. Lazy. |
| `SWITCH(value, case1, result1 [, case2, result2 ...] [, default])` | the result of the first case equal to the value (by `=`: an empty value or case matches nothing); with an even number of arguments the last is the default; else empty. A choice value takes options as cases. At least 3 arguments. Lazy. |
| `AND(b1 [, b2 ...])` | true when every argument is true; empty is false; stops at the first false. |
| `OR(b1 [, b2 ...])` | true when an argument is true; empty is false; stops at the first true. |
| `NOT(b)` | negation; empty is false, so `NOT(BLANK)` is true. |
| `ISBLANK(x)` | true when `x` is empty (empty text and empty list included); any type. Never empty. |
| `IFBLANK(x, fallback)` | `x`, or `fallback` when `x` is empty; one type. Lazy; money keeps. |
| `IN(x, v1 [, v2 ...])` | true when `x` equals one of the values; for a list of choices, when the list holds one of them. Values of the type of `x`; for a choice, options. An empty `x` gives false; empty values are skipped. |

### Text functions

Characters are counted in Unicode code points.

| Function | Meaning |
| --- | --- |
| `CONCAT(v1 [, v2 ...])` | the text forms joined, as `&`; any types. |
| `LEN(text)` | the number of characters; empty gives 0. |
| `LOWER(text)`, `UPPER(text)` | `toLowerCase()`, `toUpperCase()` (no locale). |
| `TRIM(text)` | white space removed at both ends (`String.prototype.trim`). |
| `LEFT(text, count)`, `RIGHT(text, count)` | the first or last `count` characters; count whole and at least 0; more than the length gives the whole text. |
| `MID(text, start, count)` | `count` characters from the `start`-th (1 is the first); start whole and at least 1, count whole and at least 0; a start beyond the end gives empty. |
| `CONTAINS(text, part)`, `STARTSWITH(text, part)`, `ENDSWITH(text, part)` | ignore case (both sides `toLowerCase()`); an empty `text` gives false; an empty `part` gives true when `text` has a value. Never empty. |
| `REPLACE(text, find, with)` | every occurrence of `find` (exact, from the start, not overlapping) replaced by `with`; an empty `find` leaves the text; an empty `with` removes. |
| `PAD(value, width [, fill])` | the text form of `value` with `fill` (default one space, at least one character) repeated at the start and cut so that the result has `width` characters; a text already that long is unchanged. Width whole and at least 0; a width over 10,000 is `limit_size` before anything is built. |
| `TEXT(value [, digits])` | the text form of any value; with `digits` (whole, 0 to 20) a number or money amount has exactly that many decimals, rounded half away from zero. |
| `VALUE(text)` | the number a text writes: after trimming, `-?[0-9]+(\.[0-9]+)?`; anything else is `bad_number`. |
| `LABEL(choice)` | the option's label in the tenant's base language `en` (`labels[0]`), or the option id when it has no label. |

### Number functions

| Function | Meaning |
| --- | --- |
| `ROUND(x [, digits])` | `x` (number or money) rounded half away from zero to `digits` places (whole, -20 to 20; default 0 for a number). Money: default and maximum the currency's digits. `money: 'rounds'`. |
| `ROUNDUP(x [, digits])` | as `ROUND`, away from zero. |
| `ROUNDDOWN(x [, digits])` | as `ROUND`, toward zero. |
| `ABS(x)` | absolute value of a number or money. |
| `SIGN(x)` | -1, 0 or 1 for a number or money. |
| `MIN(a [, b ...])`, `MAX(a [, b ...])` | the smallest or largest of number or money arguments (one type; money in one currency, else `currency_mix`); empties skipped; none left: empty. Money keeps. Also rollups. |
| `FLOOR(x [, step])`, `CEILING(x [, step])` | the largest multiple of `step` at most `x`, or the smallest at least `x`; step a number above 0 (default 1), else `bad_number`. |
| `MOD(a, b)` | `a - b * FLOOR(a / b)` on the exact quotient (the result has the sign of `b`); `b = 0` is `div_zero`. |
| `POWER(x, n)` | `x` to the `n`th; `n` whole from 0 to 100, else `bad_number`; `POWER(0, 0)` is 1; the range is checked as the power grows, so it stops at the first `overflow`. |

### Money functions

| Function | Meaning |
| --- | --- |
| `MONEY(amount, currency)` | money from a number and a code matching `^[A-Z]{3}$` (else `bad_number`); the amount is not rounded. |
| `AMOUNT(money)` | the amount as a number. |
| `CURRENCY(money)` | the currency code as text. |

### Date functions

| Function | Meaning |
| --- | --- |
| `DATE(year, month, day)` | a date from whole numbers; a day that does not exist is `bad_date` (no rolling over). |
| `DATE(text)` | a date from `YYYY-MM-DD`, else `bad_date`. |
| `DATE(date_time [, zone])` | the local date of the instant in the zone. |
| `DATETIME(text)` | a date-time from `YYYY-MM-DDTHH:mm[:ss[.sss]]` followed by `Z` or `±hh:mm` (records.md 2.2), else `bad_date`. |
| `DATETIME(date, hour, minute [, zone])` | the instant of that local time (hour 0 to 23, minute 0 to 59; not whole: `bad_number`; out of range: `bad_date`); gaps and repeated times as in "Time zones". |
| `YEAR(d [, zone])`, `MONTH(d [, zone])`, `DAY(d [, zone])` | parts of a date, or of a date-time's local date. |
| `WEEKDAY(d [, zone])` | 1 for Monday to 7 for Sunday (ISO). |
| `HOUR(date_time [, zone])`, `MINUTE(date_time [, zone])` | local hour 0 to 23, minute 0 to 59. |
| `DAYS(x)`, `HOURS(x)`, `MINUTES(x)` | with a number: a duration of that many days (24 hours each), hours or minutes; with a duration: the number of days, hours or minutes it spans (exact division, 20 places). |
| `ADDMONTHS(d, n)` | `n` (whole, may be negative) months later; the day is clamped to the month's end (`2026-01-31` plus 1 is `2026-02-28`). A date-time moves its local date and time in `ctx.timeZone`. |
| `STARTOFMONTH(d [, zone])`, `ENDOFMONTH(d [, zone])` | the first or last day (a date) of the month of a date, or of a date-time's local date. |
| `DATEDIFF(a, b, unit)` | whole units from `a` to `b` (negative when `b` is before `a`), toward zero; both dates or both date-times; unit `"days"`, `"months"` or `"years"` (else `bad_date`). Days of date-times are whole 24-hour periods; months are the largest whole `m` with `ADDMONTHS(a, m)` not past `b`; years are months divided by 12 toward zero. |

### Rollups

| Function | Meaning |
| --- | --- |
| `COUNT(relation [WHERE condition])`, `COUNT(relation.field [WHERE condition])` | rollup only: the number of related records (with a field: those where the field has a value). |
| `SUM(a [, b ...])`, `SUM(relation.field [WHERE condition])` | the sum of number or money values (one type; money in one currency, else `currency_mix`); empties skipped; none left: 0 for numbers, empty for money. Money keeps. |
| `AVG(a [, b ...])`, `AVG(relation.field [WHERE condition])` | the sum of the values left after skipping empties divided by their count, with 20 places; none left: empty. Money in one currency; the result is not rounded money. |
| `MIN(relation.field [WHERE condition])`, `MAX(relation.field [WHERE condition])` | the smallest or largest related value; the ordinary forms are in "Number functions". |

The rules below define these forms.

- A rollup is a call of `COUNT`, `SUM`, `AVG`, `MIN` or `MAX` whose first argument is a reverse
  relation, alone or with one field of the related type, optionally followed by `WHERE` and a
  condition over the related type's fields: `COUNT(task)`, `COUNT(task WHERE status = "Open")`,
  `SUM(invoice_line.amount)`, `MAX(handover_by_to_deal.value)`. It has exactly one argument.
- Types: `COUNT` a number (with a field, it counts the related records where the field has a
  value); `SUM`, `AVG` of a number or money keep it; `MIN`, `MAX` of a number, money, date or
  date-time keep it; anything else `type_mismatch` at the argument.
- Values: empties skipped; `COUNT` of none is 0, `SUM` of no numbers 0, of no money empty;
  `AVG`, `MIN`, `MAX` of none empty; money in two currencies `currency_mix`; `AVG` divides with
  20 places.
- The `WHERE` condition must be translatable to a version 1 condition (section "toExpr"),
  else `where_not_filterable` covering the condition. A volatile function inside it makes the
  plan volatile.
- A rollup makes the plan `cross` and needs `allow.rollup` (and `allow.cross`); its value is
  `ctx.rollup(rollupKey(node))`, loaded by the record adapter before evaluation. The adapter
  reads at most 2,000 related records for `MIN` and `MAX`; beyond, the value is empty and
  partial.
- `COUNT` exists only as a rollup: `COUNT(x)` on anything else is `type_mismatch` at its
  argument. `SUM`, `AVG`, `MIN`, `MAX` also have the ordinary form on one or more number or
  money arguments, empties skipped (`SUM` of none: 0 for numbers, empty for money; `AVG` of
  none: empty). `WHERE` on a call that is no rollup is `not_allowed_here` covering the
  condition.

### Volatile functions

| Function | Meaning |
| --- | --- |
| `NOW()` | `ctx.now` as a date-time. |
| `TODAY()` | `ctx.today` as a date. |
| `CURRENT_USER()` | `ctx.userId` as a user; empty when nobody is signed in. |

A volatile function makes the plan `volatile` and needs `allow.volatile`.

## Checking

### Check options

`checkFormula(ast, env, { expect?, allow?, moneyRound? })`:

- `expect`: the result type must equal it, else `result_type` (covering the whole text).
  `BLANK` meets any expected type.
- `allow` (each member defaults to true): `volatile: false` refuses volatile functions;
  `cross: false` refuses `via` paths, record variables and rollups; `rollup: false` refuses
  rollups; each with `not_allowed_here` covering the call or name. Value variables and the own
  reference field (`customer` alone) are not cross.
- `moneyRound` (default false): section "Money rounding".

### Purposes

The record adapter's purposes (design 4.4):

| Purpose | Allows | Result |
| --- | --- | --- |
| `computed` | everything; `moneyRound` | the field's type |
| `default` | own fields, volatile; no rollup, no cross; `moneyRound` | the field's type |
| `showWhen` | own fields, volatile | boolean |
| `rule` | everything | boolean |
| `condition` | own fields, relations, volatile, variables; no rollup | boolean |
| `value` | as `condition` | any |

### Issue order

Exactly one issue is reported, the first met in this order:

1. `too_long`, before the text is read.
2. While parsing, from the start: `syntax` and `too_deep`, whichever comes first.
3. `too_complex`, counted on the finished tree.
4. The checker's depth-first walk from the start of the text. A name is resolved where it
   stands (`unknown_name`, `relation_too_deep`, `not_allowed_here`). A call checks its name
   (`unknown_function`, then `allow`), then its arguments in order, then their number and
   types. An operator checks its operands first, then its own types and options. So
   `"a" + nope` is `unknown_name`, and `stage = "Nope" AND nope` is `unknown_option`.
5. `result_type`.
6. `money_needs_round`.

### The plan

`Plan = { v: 1, ast, type, deps, needs, volatile, cross, nodes, filterOps? }`: the resolved
tree (nodes keep `at`), the result type, the own field ids read (sorted, unique), what must be
loaded (`{ k: 'via', path, fields }` per distinct path; `{ k: 'rollup', key, fn, typeId,
fieldId, measure?, where? }` per distinct rollup, in order of first appearance), whether it
reads volatile values or other records, its node count and the condition operators of the own
fields read. A plan is JSON and data: the interpreter walks it, nothing becomes code.

## Evaluation

- `evaluatePlan(plan, ctx)` is synchronous and pure for a given context. Fields come from
  `ctx.field(id)`, paths from `ctx.via(path, fieldId)` (without `via`: empty), rollups from
  `ctx.rollup(key)`, variables from `ctx.vars` (own members only).
- Operands are evaluated from the start of the text; every operator except `AND` and `OR`
  evaluates both operands before it combines them.

### Errors

An evaluation error ends the evaluation: the result is `{ value: null, error }`. Nothing
catches it: not `IFBLANK`, not `ISBLANK`, not a comparison (`1 / 0 = BLANK` is `div_zero`), not
an `OR` whose other operand is true (`budget + unit_price = budget OR TRUE` with two
currencies is `currency_mix`). Only an operand that is never evaluated raises nothing. The form
shows an empty value with a small mark; `currency_mix` refuses a save (design 2.26).

## Limits

| Limit | Value | Code |
| --- | --- | --- |
| formula text | 4,000 characters | `too_long` (check) |
| nodes | 500 | `too_complex` (check) |
| nesting depth | 32 | `too_deep` (check) |
| relation depth | 2 references | `relation_too_deep` (check) |
| evaluation steps | 10,000 | `limit_steps` |
| list length | 200 elements | `limit_size` |
| text value | 10,000 characters | `limit_size` |
| deadline | 50 ms server, 20 ms browser, checked every 256 steps | `limit_time` |

Counting is the same in browser and server, so a formula that passes in one passes in the
other; the clock only catches what counting missed.

### Depth

Depth counts parentheses, unary operators (`-`, `NOT`) and call arguments: a `(`, a unary
operator and a call's `(` each open one level until the construct ends. Binary operators add
none. Depth is enforced while parsing: the parser stops when a construct would open level 33,
so no input overflows the stack (2,000 nested parentheses give `too_deep`, never an
exception). The issue covers the token that opens level 33: the `(` (of a parenthesis or of a
call) or the unary operator.

### Nodes

Nodes are counted after parsing: every node of the tree (literals, names, unary and binary
operators, calls and their `WHERE` conditions); a dotted name is one node and parentheses are
none. More than 500 is `too_complex`.

### Steps

A step is one node evaluated, plus one per list element read or produced (`&` reading a list,
a function walking a list). Over 10,000 steps is `limit_steps`. Without functions a list is read
only by `&`.

### Size

`limit_size` applies to every value produced, not only the result: every text an operator or
function produces and the result itself are at most 10,000 characters, every list produced and
the result at most 200 elements. Producers check the size before building. Reading a long field
is not producing it (`notes = notes` with 10,001 characters is true; `notes` alone as the
result is `limit_size`).

### Time

Every 256 steps the clock is read; when the time since the evaluation started is at least
`ctx.deadlineMs` (default 50), the evaluation stops with `limit_time`. With `deadlineMs: 0` the
check at step 256 stops (elapsed >= deadline); 255 steps finish.

`EvalContext.clock` (optional, tests only): the time source of the deadline check in milliseconds; omitted, the meter reads `performance.now()`. The corpus runs pass a frozen clock, so their results never depend on the machine's speed; `deadlineMs: 0` still stops at the check of step 256 (track TFX2).

## Issue codes and positions

Every issue is `{ code, from, to, name? }`; `name` is set for `unknown_name` only.

| Code | When | Covers |
| --- | --- | --- |
| `syntax` | the text is not a formula | the first unexpected token; a character that starts no token is that character (a character outside the basic plane: both units); at the end of the text `[length, length]` |
| `too_long` | more than 4,000 characters | the whole text |
| `too_complex` | more than 500 nodes | the whole text |
| `too_deep` | depth over 32 | the token that opens level 33 |
| `unknown_name` | a name nothing answers | the whole dotted name; `name` the first unknown segment |
| `unknown_function` | a function name not in the registry | the function name |
| `unknown_option` | a literal naming no option | the literal with its quotes |
| `ambiguous_option` | a literal naming two or more options | the literal with its quotes |
| `wrong_arguments` | a wrong number of arguments | the whole call |
| `type_mismatch` | a type the rules refuse | the smallest node whose type is wrong |
| `result_type` | the result differs from `expect` | the whole text |
| `relation_too_deep` | a third reference walked, or a path beyond a record variable's field | the whole dotted name |
| `not_allowed_here` | an unusable field, a record variable alone, a refused `allow` member, `WHERE` on a call that is no rollup | the name, the call or the condition |
| `money_needs_round` | an unrounded money result under `moneyRound` | the first unrounded node |
| `where_not_filterable` | a rollup's `WHERE` outside the `toExpr` subset | the condition |

## Error codes

| Code | When |
| --- | --- |
| `div_zero` | division by zero (number, money, duration), `MOD(a, 0)` |
| `currency_mix` | two currencies in `+`, `-`, money `/` money, `SUM`, `MIN`, `MAX`, `AVG` |
| `bad_date` | a date or date-time outside year 1 to 9999, an impossible date, a text that is no date, an unknown zone or date unit |
| `bad_number` | a whole-number argument with a fraction or out of range, `VALUE` of a text that is no number, `POWER` with an exponent outside 0 to 100, `MONEY` with a bad code, a non-positive `FLOOR`/`CEILING` step |
| `overflow` | a number, amount or duration of 10^30 or more |
| `limit_steps` | more than 10,000 steps |
| `limit_time` | the deadline passed at a clock check |
| `limit_size` | a text over 10,000 characters or a list over 200 elements produced |

## toExpr

`toExpr(plan)` translates a boolean plan of the simple subset to a version 1 condition
(records.md section 4); everything else is `{ ok: false, code: 'not_filterable', from, to }`
at the first node outside the subset. The subset:

- `AND`, `OR`, `NOT` (operators and calls);
- a comparison of an own field (system fields included) with a literal (number, text, `TRUE`,
  `FALSE`), an option, `CURRENT_USER()` (`{ var: 'user.id' }`), `TODAY()` (`{ var: 'today' }`)
  or `NOW()` (`{ var: 'now' }`), on either side (a literal first swaps the operator);
  `=` `eq`, `<>` `ne`, `<` `lt`, `<=` `lte`, `>` `gt`, `>=` `gte`;
- `ISBLANK(field)` (`empty`); `IN(field, literals...)` (`in`);
- `CONTAINS(field, text)`, `STARTSWITH(field, text)` when the field has that operator;
- a bare boolean field (`eq` true).

Fields are `{ field: <id> }`, options their id. The field's `filterOps` is the only source of
the operators it allows. A number literal that does not survive as a JSON number, a `via`
field, a variable, a rollup, arithmetic and every other call are `not_filterable`. The result
stays within depth 10 and 200 nodes and passes `parseExpr`. For every row the condition is
true exactly when the formula evaluates to true under the empty-value rules above.

## Settled rules

- Division keeps 20 decimal places; every rounding is half away from zero; `ROUNDUP` away from
  zero, `ROUNDDOWN` toward zero.
- |x| >= 10^30 is `overflow`, checked on every number and money an operator or function
  produces (and every literal and duration).
- `POWER` takes a whole exponent 0 to 100 (else `bad_number`).
- `=`, `<`, `<=`, `>`, `>=` with an empty operand are false; `<>` is exactly `NOT (=)`; two
  empties are not equal.
- `AND`, `OR`, `NOT` and `IF`/`IFS` conditions read empty as false.
- Arithmetic with empty gives empty; `&` reads empty as `""`; the empty text is empty.
- `SUM`, `MIN`, `MAX`, `AVG` skip empties.
- An empty first argument of `CONTAINS`, `STARTSWITH`, `IN` gives false (records.md 4.5).
- `=` on text is exact; `CONTAINS`, `STARTSWITH`, `ENDSWITH` ignore case (`toLowerCase()`).
- An evaluation error ends the evaluation: empty result with that code; nothing catches it.
- `SUM`, `AVG`, `MIN`, `MAX` also take one or more number or money arguments; `COUNT` is a
  rollup only.
- Lists (`multiChoice`, `multiReference`) are accepted by `&`, `CONCAT`, `TEXT`, `PAD`,
  `ISBLANK`, `IFBLANK`, the branches of `IF`, `IFS`, `SWITCH`, and the first argument of `IN`;
  by nothing else.
- Binary operators are left-associative; `NOT (x)` and `NOT(x)` mean the same.
- Only the first syntax issue is reported; the checker reports the first issue of a
  left-to-right, depth-first walk: `issues` has one entry.
- Depth counts parentheses, unary operators and call arguments, and is enforced while parsing
  (stops at 33, never a stack overflow).
- Nodes are counted after parsing.
- A step is one node evaluated plus one per list element read or produced.
- `limit_size` applies to every value produced, not only the result.
- A field key wins over a system name, which wins over a variable, which wins over a reverse
  type key.
- `<type>_by_<field>` replaces the bare key when a type has two references.
- `cross` is true for `via` paths, rollups and record variables.
- `LABEL` of an option with no label gives the option id.
- Money rounding (design 2.26) applies only with `moneyRound: true`, which the record adapter
  passes for the purposes `computed` and `default`; design 10.3's `quantity * unit_price` is
  written `ROUND(quantity * unit_price)` for a stored money field.
- Money fields reached through a `via` path and `SUM`, `MIN`, `MAX` money rollups count as
  money fields (already rounded); an `AVG` money rollup needs `ROUND`.
- `limit_time`: with `deadlineMs: 0` the check at step 256 stops (elapsed >= deadline).
- `MIN` and `MAX` rollups read at most 2,000 related records in the adapter; beyond, empty and
  partial.
- Positions: `syntax` the first unexpected token (`[length, length]` at the end); `too_long`,
  `too_complex` the whole text; `too_deep` the node at depth 33 (the token that opens it);
  `unknown_name` the whole dotted name, `name` the first unknown segment; a type issue the
  smallest node whose type is wrong; `result_type` the whole text.
- `AND` and `OR` (operators and functions) stop at the operand that decides.

## The corpus

`packages/formula/test/corpus/*.json`, each an array of examples, read by
`test/corpus-format.ts` (`loadCorpus()`, `loadEnvs()`, `FUNCTION_NAMES`, `OPERATORS`,
`callsOf`). Every example is `{ name, formula, env, record, expected, options?, ctx? }`:

- `name` unique across the corpus; `env` a key of `test/envs.json`;
- `record`: the own record's values by field id (system fields by their record store name,
  `ownerId`), or `null` for a record with every field empty;
- `expected`: `{ type, value }` (the plan's type and the value), `{ error }` (the evaluation
  error), or `{ issues: [{ code, from, to, span, name? }] }` (exactly one issue; `span` is
  `formula.slice(from, to)`);
- `options`: `CheckOptions`;
- `ctx`: `{ now?, today?, timeZone?, userId?, deadlineMs?, via?: { "<dotted name>": value },
  rollups?: [value...], vars?: { "<name>": value | { "<field name>": value } } }`; `rollups`
  are given in the order the rollups first appear in the formula.

The function-free files are `syntax`, `literals`, `operators`, `empty`, `types`, `names`,
`options`, `relations`, `variables`, `errors`, `limits`; none calls a name of
`FUNCTION_NAMES` (a call of a name outside the list, such as `FOO(1)`, gives
`unknown_function`). Without those functions `wrong_arguments`, `where_not_filterable` and
`bad_number` cannot be reached; the function files add them.

### Value encoding

| Type | Encoding |
| --- | --- |
| text | a string |
| number | `{ "num": "12.5" }` |
| money | `{ "money": "10.50", "currency": "EUR" }` |
| boolean | `true` or `false` |
| date | `{ "date": "2026-03-15" }` |
| dateTime | `{ "dateTime": "2026-03-15T10:30:00.000Z" }` |
| duration | `{ "ms": "3600000" }` |
| user, record, choice | the id |
| list | an array (never empty) |
| empty | `null` |

Numbers and amounts compare by value (`"1050"` equals `"1050.00"`).

### Environments

`test/envs.json`: `{ "<env>": { typeId, fields: { "<name>": { id, type, options?, target?,
computed?, filterOps?, unusable? } }, reverse?: { "<name>": { typeId, fieldId, env } }, vars?:
{ "<name>": FType | { record: "<env>" } } } }`. In `vars`, `{ record }` names an env (a record
variable). `labels[0]` is the `en` label; ids are lower-case UUIDs, system fields excepted.
`deal` covers every field type with the `filterOps` of records.md 2.1 plus `empty`, the six
system names, a reference (`customer`) with a second hop (`customer.region.country`), a
reverse relation (`task`), a `_by_` pair (`handover_by_from_deal`, `handover_by_to_deal`), a
long text, an unusable field, and the variables `old`, `threshold`, `cutoff`. `contact` holds
the collisions (variables `title`, `owner`, `note` and the reverse relation `note`).

### Default context

now `2026-03-15T10:30:00.000Z`, today `2026-03-15`, zone `Europe/Paris`, user
`0190a5e0-0000-7000-8000-00000000aaaa`, deadline 50 ms, currency digits EUR 2, USD 2, JPY 0,
KWD 3, every other code 2.

### Corrections

`test/corpus-corrections.json` is `[{ name, expected, rule, reason }]`. `loadCorpus()` replaces
the named example's `expected` with the entry's. `rule` is the exact text of a heading of this
document; `reason` says why the example contradicts it. An implementing step adds an entry
instead of stopping; its reviewer confirms it against the cited heading.

## Compatibility

A change of the grammar may add forms and never changes the meaning of a text that parsed
before; the corpus proves it.
