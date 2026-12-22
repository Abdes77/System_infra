# TADLS05 · Accounts and pages: review

No changes needed.

Changed after the full run: nothing. No frozen contract file changed in the step.

Pages opened (22 December 2026):

- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-access-control-by-role?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11

## What was checked

- Fixtures of the three operations against these pages: method, address, field names, role, state and status words, paging, success status.
  They agree. The six `listIdentities` files have the checksums of the builder's `Fixtures first:` list.
- `accounts.ts`: request, `usable`, `payable`, long ids, the cursor, `unknown` for an account without id, name or currency. As in the brief;
  the request builder and the reader are exported for TADLS13.
- `identities.ts`: the two roles, both member names, both URN forms, brand pages left out, each organization once, the next cursor counted
  over the raw rows, a cursor that is not digits is a `TypeError`.
- Security: ids and cursors go into an address only checked or percent-encoded; no answer is quoted in an `unreadable` error.
- `vendor-words.test.ts` runs the real check, which the step did not change. `wire.ts` did not change either.
- The additions to `json.ts`, outside "Owns", are small, additive and named in the builder's report.

## Commands

- `tadl-checks.mjs` `fixtures`, `words`, `notes`, `scope`, `contract`: ok. `tests` with the three files: 401 passed, `KAD14 3 of 28`.
- `node tools/checks/no-crm-code.mjs`: ok, 1361 files.
- `node tools/verify.mjs --only typecheck` (all 38 tasks from the cache), `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: the brief and the track's contract, section 1, forbid it to a reviewer. The builder's run stands.

## Observations, nothing to fix in this step

- Low: `listIdentities/error.json` has `confirmed: true`, but the page of the roles shows no error body. The fixture's note says so, and the
  form is the error page's.
- Low: the page of the roles describes 401 as "Malformed requests"; the wire reads it as class `auth`, as Q41.1008 and TADLS04 have it. A
  wrong request of ours would look like an expired sign-in there.
- Low: `nextStart` ends the list on an answer with no rows even with a `next` link, as the contract (section 4) says. If LinkedIn ever
  sends an empty page in the middle, later Pages would be missed. No page shows such an answer.
