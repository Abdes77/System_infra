STATUS: DONE

# TUI17S16a: main's new lint rule, one line of the lazily loaded data layer

`Object.assign(loading, …)` in `later.ts` returned the promise it marks, and the rule `noFloatingPromises` of main ad16bedf9 refuses a promise nobody waits for. The two members `status` and `value` are set one by one now. What `use()` reads is the same; nothing a person sees changes. No suppression and no change of the rule.

The same line was part of the tree of the full `pnpm verify` of S16 (exit 0 in 3125 s).

## Checks

- `pnpm test packages/runtime/test/inbox packages/runtime/test/meetings`: Test Files 29 passed (29); Tests 658 passed (658);
- typecheck, lint and check: run by the gate

Existing code (rule 14): no search, a repair of one line. Plan changes needed: none. Not checked: nothing beyond the above.
