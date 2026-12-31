# Review of TIMPVDS02 · The connector `monday`, its feature key and labels

No changes needed.

I found no fault that needs a repair in this step. Four points for later steps are below. I changed no file of the repository. No request went to `api.monday.com`. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) and no protected path is changed by the step, apart from the added lines the brief names (contract.test.ts, registry.test.ts, features.ts, the catalogs).

## What I ran

- The step's four test files, before and after planting: 253 passed (monday-connector 122, monday-fake 101, registry 11, contract 19), none skipped.
- The gate's `tsc` line for monday-connector.test.ts: exit 0.
- The three phases `typecheck`, `lint`, `check`: exit 0 each.
- **No new full `pnpm verify`.** The brief asks a reviewer for one only after a change to a file of its first line. The seven files still have the hashes of `.tmp/mo-verify-TIMPVDS02.sha`. I read the builder's run instead: exit 0 after 3,853 s, 97,023 passed, 63 skipped, 0 failed, begun 25 December 2026 02:06:54 UTC, with both monday files in it.
- Line counts: contract.test.ts `2 1`, connectors/registry.test.ts `1 0`, types/index.ts `1 0`. en.json and ar-XB.json have the same 20 keys under `connectors.monday`.

## What I planted

One at a time in `monday.ts`, each restored and compared, each against monday-connector.test.ts (122 tests). All 13 turned it red:

| Fault | Failed |
| --- | --- |
| an input written into the document instead of into `variables` (named in the brief) | 91 |
| errors ignored where `data` stands beside them | 33 |
| the vendor's word handed on beside our code | 45 |
| a page of a group asked with the text without a group | 42 |
| an odd `t` falls back to `w` | 4 |
| an unknown input ignored | 2 |
| a missing cursor taken as the end | 1 |
| the child board gone, not noticed | 1 |
| two groups accepted | 1 |
| unknown ids of subitems taken as none | 1 |
| the cost of the page left out of the wait | 1 |
| `too_large` from half a budget instead of nine tenths | 1 |
| `not_found` before `cursor_expired` in the order | 1 |

**The "Done when" sentence on the cleaning in call.ts does not hold as written**, as the builder reports. With both cleanings in call.ts taken out all 122 tests stay green, because monday names no `cleanSecrets`. With the cleaning of the gate taken out (`packages/egress/src/request.ts`) both `secrets` tests for the echoed token go red. So the property is tested, at the place that does the work. Both files were restored and compared.

## What I fed it

A throwaway test, deleted: cursors of 4 MB made for backtracking (20 ms at most), a million rows (0.4 s), a doubled `errors` key, a code that is a list or empty, words only, `errors` inside `data`, a group and a page together, `__proto__` in a board and as an input, a String object as an id, a byte order mark, a 204 with a body, a cost of 1e300, blanks round the semicolons of a header. Nothing threw but `ConnectorInputError`, no refusal gave a row, and a foreign host in the connection did not change the address.

## What I read

The brief, the diff, monday.ts and its test in full, VENDOR_FACTS.md, answer.ts, the call path in call.ts, and who can call an operation: the import's runner takes `import_*` only; scheduled imports and data sources refuse monday, since no operation has `rows`; workflow steps are the open point the builder names.

## For later steps (none is a fault here)

1. **TIMPVDS03b, 03d:** `read` cannot see that `parent` (import_fields) or `before` (import_objects, import_users) was asked for. An answer without the member comes out without it and without an error. The source should treat it as `bad_answer` when it asked for one. GraphQL should never leave it out, so this is low.
2. **TIMPVDS03d:** `ids: null` means unknown, never none. Its brief does not mention the value.
3. **Any grant of `intake.monday`:** the two conditions in the head of monday.ts stand (the token in JSON `\u` escapes, TIMPVG; workflow steps that can call `import_*`, TIMPVH).
4. **Live check (TIMPVDS05a):** a budget refusal known by its words alone ("Complexity budget exhausted, query cost ...") is `bad_answer`, not `rate_limited`. The vendor's page gives that error a code, so nothing was changed.
