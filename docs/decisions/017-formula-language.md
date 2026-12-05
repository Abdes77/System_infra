# 017. The formula language

- **Status:** accepted, 5 December 2026
- **Reversibility:** hard once tenants have written formulas. The syntax becomes a public promise.
- **Covers:** formula language for computed fields, validation, conditional display, numbering and permission row scopes.

## In plain language

Formulas are the small expressions that people who customize the app write, such as `IF(amount > 10000, "Needs approval", "OK")` or `quantity * unit_price`. One language is used everywhere a rule is needed: computed fields, validation rules, "show this block only when…", default values, number patterns, workflow conditions and permission rules.

The choice: **a spreadsheet-style language of the platform's own, small and strictly limited, built with a standard parsing library.** Spreadsheet style because tenant admins and AI assistants already know it. The platform's own because every ready-made option examined has a licence, security or fit problem, and because the platform needs to *analyse* formulas, not just run them.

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
- **Typed.** Text, number (exact decimal), money (amount plus currency), boolean, date, date-time, duration, record reference, list. A formula is checked against the record type's fields when it is saved; errors are shown to the author immediately, in plain language.
- **Spreadsheet syntax:** function calls in capitals, `&` for joining text, `=`, `<>`, comparison and arithmetic operators, field names, and dot access through a relation (`customer.country`). Rollups over related records: `SUM(lines.total)`, `COUNT(tasks WHERE status = "Open")`.
- **A function registry** is the extension point (decision 010). Each function declares argument types, return type, whether it is volatile, documentation and examples.
- **Stored as text and as a parsed tree.** The tree is what the platform analyses.

### What the platform does with the parsed tree

1. **Dependencies.** It knows exactly which fields a formula reads, so it can recompute stored values when those fields change, and detect circular references at save time.
2. **Where it runs.** The same evaluator runs on the server (authoritative) and in the browser (instant feedback for conditional display, validation messages and live totals in forms).
3. **Permissions.** A formula that reads a field the viewer may not see yields "hidden" for that viewer; a permission row scope is restricted to the subset that can be turned into SQL (decision 012).
4. **Stored or computed on read.** Non-volatile formulas over the record and its direct relations are computed at save time and stored, so they can be indexed, filtered and totalled. Volatile formulas are computed when read.
5. **Translation to SQL** for the restricted subset used in row scopes and saved-query filters.

### Limits

- Maximum formula length 4,000 characters; maximum nesting depth 32; maximum relation depth 2.
- Rollups over related records are recomputed by a background job when the related records change, so a rollup may lag by a few seconds.
- No user-defined functions in v1. Anything beyond the language is a workflow, a staff script, or a new registered function.

### How it is proven

- A specification document with examples for every function; every example is an automated test.
- Generated tests: random valid formulas must parse, print and re-parse to the same tree; the browser and server evaluators must agree; the SQL translation of a row scope must select exactly the rows the evaluator accepts.
- Mutation testing on the package (decision 026).

## Consequences

- Roughly two to three thousand lines of core code that the platform owns. It is the kind of code that automated tests can pin down completely.
- Familiar syntax for authors, and AI assistants produce it reliably.
- The language is not Excel. Functions are added deliberately; unsupported Excel functions give a clear error.

## When to revisit

- Maintaining the language absorbs disproportionate effort, or customers ask for an industry-standard rule language: adopt CEL. Because the language is already pure, typed and tree-based, existing formulas could be translated mechanically.
