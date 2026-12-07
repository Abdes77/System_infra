# 017. The formula language

**Status (7 December 2026): Holds, with changes.** Nothing of it is built: formulas and computed fields are roadmap group F4, which compiles to the JSON condition format the MVP already has (`docs/contracts/records.md` §4; R37), and the classification tags it relies on come with F10. One change: the MVP stores money as whole minor units, a JSON integer with its currency code, not as decimal text (see "Exact numbers" below).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** hard once tenants have written formulas. The syntax becomes a public promise.
- **Covers:** formula language for computed fields, validation, conditional display, numbering and permission row scopes.

## In plain language

Formulas are the small expressions that people who customize the app write, such as `IF(amount > 10000, "Needs approval", "OK")` or `quantity * unit_price`. One language is used everywhere a rule is needed: computed fields, validation rules, "show this block only when…", default values, number patterns, workflow conditions and permission rules.

The choice: **a spreadsheet-style language of the platform's own, small and strictly limited, built with a standard parsing library.** Spreadsheet style because tenant admins and AI assistants already know it. The platform's own because every ready-made option examined has a licence, security or fit problem, and because the platform needs to *analyse* formulas, not just run them.

Two safety rules follow from that analysis. **A computed value is as confidential as its most confidential ingredient:** a user who may not see salaries cannot see a field calculated from salaries. And **a formula that looks at other records is worked out fresh for each reader, using only what that reader may see,** unless its author knowingly chooses to store one figure for everyone. Amounts of money are always calculated exactly, never with the approximate arithmetic computers use by default.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| HyperFormula (spreadsheet engine) | Version 4.0.0 (2 December 2026) changed "from GPLv3 to a proprietary license". Also models cells in a grid, not fields on records. https://raw.githubusercontent.com/handsontable/hyperformula/master/CHANGELOG.md | Rejected |
| expr-eval | No release since 2019; code-execution and prototype-pollution vulnerabilities (CVE-2025-12735, CVE-2025-13204). https://kb.cert.org/vuls/id/263614 | Rejected |
| JSONata | Maintained (2.3.1), but had a critical arbitrary-code-execution vulnerability in 2026 (CVE-2026-77413), and its syntax is unfamiliar to business users. https://osv.dev/vulnerability/CVE-2026-77413 | Rejected |
| JSONLogic | Rules as JSON trees. Good for machines, unreadable for people; no text syntax. | Rejected as the user-facing language |
| CEL, Google's Common Expression Language | A real standard, side-effect free, designed to be analysed. TypeScript implementations: `@marcbachmann/cel-js` 8.0.0 (MIT, one maintainer, "most of the CEL spec") and `@bufbuild/cel` 0.6.2 ("Status: Beta"). Syntax is programmer-style (`a > 10 ? "x" : "y"`). https://registry.npmjs.org/@marcbachmann/cel-js , https://raw.githubusercontent.com/bufbuild/cel-es/main/README.md | Runner-up |
| **Own spreadsheet-style language on Chevrotain** | Chevrotain 13.2 (Apache-2.0) is a mature, widely used parser toolkit for TypeScript with no code-generation step. https://registry.npmjs.org/chevrotain | **Chosen** |

## Decision

### Properties of the language

- **Pure and deterministic.** A formula computes a value from its inputs. It cannot change data, call the network or loop without bound. Functions that depend on the clock or the current user (`NOW()`, `CURRENT_USER()`) are marked *volatile*.
- **Typed.** Text, number, money, boolean, date, date-time, duration, record reference, list. A formula is checked against the record type's fields when it is saved; errors are shown to the author immediately, in plain language.
- **Exact numbers, never floating-point.** *Floating-point* is the fast but approximate way computers usually store numbers, in which 0.1 + 0.2 does not come out as exactly 0.3. The language does not use it anywhere. Numbers are exact decimals, computed by the same decimal library in the browser and on the server so both give the same answer to the last digit. **Money** is an exact decimal amount plus a currency code; adding two currencies is an error the author sees at save time, not a silent wrong total. In stored documents the MVP writes a money value as whole minor units with its currency (`{"amount": 125000, "currency": "EUR"}` for 1,250.00 EUR; `docs/contracts/records.md` §2, R43). A whole number is read back exactly, so the floating-point problem does not arise; this record had proposed a decimal string (`"1250.00"`) for the same reason (decision 007). Rounding is explicit: each currency has a number of decimal places and one stated rounding rule, and `ROUND` is the only place where digits are dropped.
- **Two kinds of date.** A **date** is a calendar day with no time and no time zone (an invoice date, a birthday): 31 March is 31 March for every user wherever they sit. A **date-time** is an exact moment, stored in UTC and shown in the user's time zone. The two cannot be compared or subtracted without an explicit conversion (`DATE(created_at, "Europe/Paris")`), which removes the commonest source of off-by-one-day errors in business software.
- **Spreadsheet syntax:** function calls in capitals, `&` for joining text, `=`, `<>`, comparison and arithmetic operators, field names, and dot access through a relation (`customer.country`). Rollups over related records: `SUM(lines.total)`, `COUNT(tasks WHERE status = "Open")`.
- **A function registry** is the extension point (decision 010). Each function declares argument types, return type, whether it is volatile, documentation and examples.
- **Stored as text and as a parsed tree.** The tree is what the platform analyses.

### What the platform does with the parsed tree

1. **Dependencies.** It knows exactly which fields a formula reads, so it can recompute stored values when those fields change, and detect circular references at save time.
2. **Where it runs.** The same evaluator runs on the server (authoritative) and in the browser (instant feedback for conditional display, validation messages and live totals in forms). The browser only ever evaluates over values the server has already sent to that user.
3. **Classification is inherited.** Fields can carry *classification tags* (`personal`, `financial`, `secret`, or tags the tenant defines; decision 012), and roles can be denied fields by tag. A computed field automatically carries **every tag of every field it reads, directly or through other formulas**, and the strictest rule that applies to any input applies to the result. A role that may not see `salary` therefore cannot see `salary * 12` either, in a list, a filter, a sort, a total, an export, search, history or an AI answer. An inherited tag cannot be removed from a computed field in v1, even when the formula reveals very little (for example one that only tests whether a secret field is filled in): the safe answer is the only answer.
4. **Stored or computed on read** (see the next section).
5. **Translation to SQL** for the restricted subset used in row scopes and saved-query filters. A row scope may only read fields of the record itself, its owner and its organisation unit; it cannot read a computed field that depends on other records.

### Stored or computed on read

A value that is stored once is the same for everyone who reads it. That is safe only when everyone allowed to see the result is also allowed to see what it was built from. The rule that follows:

| Formula reads | Default | Why |
| --- | --- | --- |
| Only fields of its own record, no volatile function | **Stored** at save time, inside the save | Can be indexed, filtered, sorted and totalled. It carries the inherited tags, and the record's own row rules already cover it. |
| A volatile function (`NOW()`, `CURRENT_USER()`) | **Computed on read** | The answer depends on when and for whom. |
| **Other records**: a relation (`customer.credit_limit`) or a rollup (`SUM(lines.total)`) | **Computed on read, under the reader's own permissions** | The reader may not be allowed to see the related records. Related records and fields the reader may not see are left out of the calculation exactly as they would be left out of a list, and the result is marked "partial" when anything was left out, so a total is never silently wrong. |
| Other records, **explicitly declared stored** by the author | **Stored**, recomputed by a background data job when an input changes (it may lag by a few seconds) | Needed when the value must be filtered, sorted or totalled on large data. |

Declaring a cross-record formula stored is a deliberate act with three conditions, all checked when the configuration is published:

1. The stored value carries the inherited tags of all its inputs, as in point 3 above.
2. The author is shown, in plain words, that every user who can see this field will see a figure computed over **all** related records, including ones that user could not open, and must confirm it. The confirmation is recorded with the release.
3. The publish is classified as **"needs a data job"** (decision 009): existing records are recomputed in batches by the worker before the new release goes live, and progress is shown. The same applies whenever the expression of an already stored formula is changed, or a stored formula is switched to computed on read or back. Such a publish is not instant, and rolling it back runs the job again in the other direction; the builder says so before the author confirms.

Computed-on-read formulas over other records are limited so that they stay fast: they are evaluated only for the rows actually shown (a page of a list, one record), with a cap of 200 related records read per value; beyond that the author is told to declare the field stored. They cannot be used as a filter or a sort on a list.

### Limits

- Maximum formula length 4,000 characters; maximum nesting depth 32; maximum relation depth 2.
- Stored rollups are recomputed by a background job when the related records change, so they may lag by a few seconds. The job receives identifiers only and loads the records itself inside the tenant's context (decision 016).
- Computed-on-read formulas over other records: at most 200 related records per value; not usable as a filter or sort.
- No user-defined functions in v1. Anything beyond the language is a workflow, a staff script, or a new registered function.

### How it is proven

- A specification document with examples for every function; every example is an automated test.
- Generated tests: random valid formulas must parse, print and re-parse to the same tree; the browser and server evaluators must agree to the last digit; the SQL translation of a row scope must select exactly the rows the evaluator accepts.
- Classification tests, part of the permission matrix (decision 012): for generated chains of formulas, a user denied any input field must be denied the result on every route (list, filter, sort, total, export, search, history, API, AI). A stored cross-record formula published without the confirmation must be refused.
- Money and date tests: sums of generated amounts must equal a reference calculation exactly; mixing currencies, or a date with a date-time, must be rejected at save time.
- Mutation testing on the package (decision 026; target, not built in the MVP).

## Consequences

- Roughly two to three thousand lines of core code that the platform owns. It is the kind of code that automated tests can pin down completely.
- Familiar syntax for authors, and AI assistants produce it reliably.
- The language is not Excel. Functions are added deliberately; unsupported Excel functions give a clear error.
- Cross-record formulas are safe by default and slower by default. An author who wants them fast (stored) must accept, knowingly, that the figure is the same for every reader.
- Changing a stored formula is no longer an instant publish. On a large record type the recomputation can take minutes; the release goes live when it finishes.
- A computed field can be more restricted than its author expected, because tags are inherited. The "why can this user see this?" tool (decision 012) shows which input caused it.

## When to revisit

- Maintaining the language absorbs disproportionate effort, or customers ask for an industry-standard rule language: adopt CEL. Because the language is already pure, typed and tree-based, existing formulas could be translated mechanically.
- Authors are regularly blocked by inherited classification on formulas that reveal nothing sensitive: add a staff-only, audited way to lower a computed field's classification.
- Computed-on-read formulas over other records miss the response-time budget in real use: lower the 200-record cap or require such fields to be declared stored on large record types.
