# TADLS06 · Structure and `findByMarker`: review

No changes needed.

Changed after the full run: nothing. No frozen contract file changed in the step, and no file was copied from elsewhere.

Pages opened (22 December 2026):

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11

## What was checked

- Requests against the pages: the status words each search takes, the filter by parent, `FINDER` for creatives, `sortOrder` by id in all three
  finders, `pageSize`, `pageToken`. Without the test filter all three finders give test objects too, so none is hidden by a default.
- `getObject`: bare id in the path for groups and LinkedIn campaigns, encoded URN and `fields` with `metadata` for a creative; 404 is null.
- Reading, against the brief and Q41.1012: every status and review word, an unknown word is `active`, budgets only in `ctx.currency` and exact,
  the end day (exclusive end less one millisecond), parents, names, ids over the safe range, a missing id makes the answer class `unknown`.
- `findByMarker`: name ending or landing address, the cursor passed on without a match, an empty marker refused in `build` and in `parse`.
- Security: ids and cursors go into an address only checked or percent-encoded; no part of an answer is quoted in an `unreadable` error.
- Tests: the tables of `objects.test.ts` hold every item of "Done when" and assert exact values, for `getObject` and the list alike. The harness
  files and the fixtures of TADLS03 are unchanged; the 7 new fixtures have the checksums of the builder's `Fixtures first:` list.
- The export of `oneOf` in `accounts.ts`, outside "Owns", is small, additive and named in the builder's report.

## Commands

- `tadl-checks.mjs` `fixtures` and `notes` with the three operations, `scope`, `contract`, `words`: ok.
- `tadl-checks.mjs tests conformance.test.ts objects.test.ts`: 508 passed, `KAD14 6 of 28`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: the brief and the track's contract, section 1, forbid it to a reviewer. The builder's run stands.
- The builder's 15 deliberate breaks of `objects.ts` were not repeated.

## Observations, nothing to fix in this step

- Medium, open: the size of a list answer, as the builder reports. The list requests have no `maxResponseBytes`, so a page of 100 objects must fit
  the gate's 1,048,576 bytes. LinkedIn campaigns with very long targeting lists could go over it, and the account could then not be listed.
  Not measured. The fixtures of TADLS03 fix the request without this member, so the change needs a decision of the plan; TADLS12 or a
  later step that measures sizes is the place.
- Low: `getObject` does not compare the id of the answer with the id it asked for. The brief does not ask for it, and no page shows such an answer.
- Low: an end that cannot be read is `endDay` null, the same as "no end". For the reader that is the careful side: it looks as if it runs on.
