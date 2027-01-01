STATUS: DONE

The join of TIMPVA with main 44bf6a0d1 (through T15D, `fb52f37eb`) and TIMPVJ (`28314f454`).

## Faults in shared code (not changed here)

1. **The rest of TIMPVAS04-F3, new, low.** Through a pasted token our client secret, written by Airtable into a cell,
   still comes out whole: `clientSecretValues` (`connectors/oauth/flow.ts`) knows none for a connector without `oauth`.
   Nothing we send by that connection holds it. Pinned: `known gap: by a pasted token the client secret ...`.
2. Known before and still there: G2, G4, G5, G6 (TIMPVW), H15 (TIMPVH), and G7: `cleanJson(answer, clean)` still stands
   in `connectors/call.ts`; its repair on `claude/final-build-timpvg` is not in this tree.

No new behaviour of main was found wrong. Not ours, so left: the comments in `connectors/types/monday.ts` (lines 32 to
35) and `intake/sources/monday.ts` (28 to 31), and ARCHITECTURE line 13810, still say that the runner sees the status
only. It reads `readError` now.

## The eight tests

Tests 1, 2, 6, 7 and 8 have one cause: `run.ts` now takes the code an operation's `readError` names. Airtable names
`quota_spent` for `PUBLIC_API_BILLING_LIMIT_EXCEEDED`, and `nextWait` stops at once for it (`wait.test.ts` holds that).
**Right**: the month's calls are spent and each further try costs one. monday's connector maps its spent day to the same
code. Notion has no `readError`, and Jobber gives waits only. The two other forms of a 429 keep their old expectations.

| # | Verdict | Now |
| --- | --- | --- |
| 1 harden, H8 | right, turned | refused at each of the 4 pages, both entries: stops with no further request, place and row count kept, nothing marked; read again from its state it is whole, each row once |
| 2 harden, `known gap: lists ...` | right for the spent form, split | objects and files refused at every call: `quota_spent`, one request, nothing left out, whole from the place. The forms `error` and `errors` stay a known gap (no wait, TIMPVW) |
| 3 harden, client secret | right, turned (4a47562c4, abed02c4c) | `[secret]` in cell, offset, file name and table name, in each form we send it; nowhere in answers, logs or records |
| 4 signin-harden, G3 | right, turned (84788b06b and after) | `unavailable`, nothing marked, no request within the pause; a read under way keeps its place and goes on whole afterwards without a new sign-in |
| 5 airtable.test, offsets of objects | **fault in the Airtable source, repaired** | the old expectation holds again |
| 6 airtable.test, spent waits 30 s | right, turned | stops at once; a month later whole from its place |
| 7 airtable.test, spent for good | right, turned | each of three starts makes one request and stops; whole once it is lifted |
| 8 airtable.test, list | right, turned | `quota_spent` for account, objects, files and fields, one request each |

Number 5: the connector reads "offset not available" as `cursor_expired` and cannot see whether the request had an
offset. The source handed that on for a first page, so a caller would have started again without end. `account` and
`fields` had the same fault, unseen. `intake/sources/airtable.ts` now has one function, `refusalOf`, for account,
objects, fields and rows (files go through objects): 422 or 400 is `cursor_expired` with an offset, `refused` without.

## Added

- G1: refreshed during page 1, 2 or 4, and during a question. All 340 rows once, one refresh, no 401 in the records.
- N1 and N2 for Airtable; 503 and 429 with `Retry-After: 600`; no question without an offset says `cursor_expired`.
- The other `known gap:` tests were read: each is still green for its own reason.
- Documents: ARCHITECTURE, THREAT_MODEL, HUMAN_TODO 12.TIMPVA-2 and -4, FINDINGS (7 lines), BUILD_REPORT, DECISIONS.
  No line named `graphql` 16 as the present for Jobber outside a dated decision, so only ours was added.

## Runs

| Command | Result |
| --- | --- |
| vitest `packages/server/test/intake/sources` | 40 files, 3,751 passed |
| vitest `packages/server/test/connectors` | 23 files, 755 passed |
| vitest `isolation/oauth.test.ts`, `packages/api-contract/test`, `packages/egress` | 22 files, 695 passed, 3 skipped (live egress tests, need the internet) |
| `verify --only` typecheck, lint, check | exit 0 each; lint and check again after the last document |
| `frozen --reviewed`, `e2e-gate --reviewed` | exit 0 each |

No full `pnpm verify`, as ordered.

## Proof: the old fault planted, seen red, file restored byte for byte

| Planted | Red |
| --- | --- |
| runner ignores the named reason | 7 (tests 1, 2, 6, 7, 8) |
| a stopped read loses its place | 3 (tests 1, 6) |
| the source hands `cursor_expired` on without an offset | 3 (test 5 and the new one) |
| client secret not cleaned | 1 (test 3) |
| every refusal of a refresh final | 1 (test 4) |
| no second try after a 401 | 4 (G1) |
| scopes not cut; a token in `scope` kept | 1 each (N1, N2) |
| `Retry-After` ignored | 2 |

## Open

The faults at the top. Nothing is committed. The change to the Airtable source has had no independent review.

## After the push (25 December 2026, 21:12 UTC)

GitHub's `tests (6)` was red on 00bf0adce, by the join: `packages/server-admin/test/fleet/alert-rules.test.ts` spells out the
connectors of the staff alert `oauth_client_refused`, which main builds from the registry. `airtable_signin` and `jobber` have
an OAuth client of ours, so the alert rightly names them; the test's two lists now do too, still exact. The four files of tests
around it: 123 passed. Changed after the independent reader had finished, so not read by them.
