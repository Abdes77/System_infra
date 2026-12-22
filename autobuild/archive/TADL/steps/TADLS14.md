# TADLS14 · Harden

## Outcome

An agent that wrote none of this code has tried to break it. No answer, however broken, makes `parse` throw or
passes as a success; no id, name, cursor or text changes the meaning of a request; every open point of the
reviews is closed; and the conformance test now fails on any gap: 28 of 28.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1007 to Q41.1009 (lines 136 to 180), Q41.1026 and Q41.1027 (384 to 397), "Decisions taken by default"
- packages/ads-wire-linkedin/src/**/*.ts and test/*.ts; of the fixtures only `createCampaign`, `createAdGroup`, `createAd`,
  `setStatus`, `setBudget`, `setBid`, `setEndDay` (the operations that cost money)
- the earlier reports by one command, not whole:
  `grep -nE -A4 '^[-*` ]*(Open points|Deviations|Not confirmed|Fixtures changed|Changed after the full run|Spec differs):' autobuild/reports/TADLS*.md`
- docs/research/advertising-wire-linkedin.md: `## Settled questions`, `## Not confirmed`

## Owns

- packages/ads-wire-linkedin/** except `src/wire.ts`; docs/DECISIONS.md (`- TADLS14:` lines)

## Do not change

- `src/wire.ts`; the public surface; `package.json`; every file outside the package but `docs/DECISIONS.md`. Fixtures
  change only with the vendor's sentence under `Fixtures changed:`. Loosen no test.

## Interfaces

- `test/parse-never-throws.test.ts`: fixed seed, `mulberry32`, 5,000 cases over all 28 operations and `leadHook`, made
  from the answer and error fixtures: cut bodies, wrong types, missing members, bytes that are not UTF-8, unknown
  words, numbers out of range, `__proto__` keys, very deep JSON (100,000 levels), an empty body, every status from 100
  to 599. No exception; no change is `ok` without the vendor's own success status; every error has a code of at most
  100 and a message of at most 1,000 characters without control characters. It prints `Exceptions of parse: 0 of 5000`.
  Cases of `listLeads`, `leadHook` and `sendResults` carry a marker e-mail address and phone number in the answer; no
  error's `message`, `code` or `field` holds either.
  Each test stays well under vitest's 5 s limit beside the whole suite: split by operation, never raise the limit.
- `test/injection.test.ts`: through every input text, id, marker and cursor of every operation: `&`, `?`, `#`, `/`, `..`,
  `)`, `,`, `%2F`, line breaks, `{{secret:oauthAccessToken}}`, quotes and `"}}`. Either a `TypeError`, or a request with the
  same path shape, the same query names and the same body members as the harmless input; `secrets` never grows; the
  account read by `accountOf` stays the same. No exception text holds an e-mail address, phone number or secret.
- Settled questions 3, 4, 7, 12 to 14, 17, 18, 20, 22 and 23 of the research document: for each, name the test that
  fails when the code does otherwise, and write the ones that are missing (a draft ad group, the four refused place
  forms, the 204 to a batch, `CANCELLED`, 408, a disabled rule, `lla` in the conversion's URN).
- `test/conformance.test.ts` (this step may edit it): the operations of `wire` are exactly 28, and a missing fixture, page, date or note fails.
  `test/surface.test.ts`: exactly the 23 and the 5 names. `WIRE_NOTES` has exactly 29 entries (28 and `leadHook`).
- Read each request against the vendor's page once more for the four operations that cost money
  (`createAdGroup`, `setBudget`, `setBid`, `setEndDay`), and say so.
- **The size of a list answer** (open risk of TADLS06). `listObjects`, `findByMarker` and the other finders with 100 rows a page carry
  no `maxResponseBytes`, so the gate's 1,048,576 bytes hold; a page of LinkedIn campaigns with long targeting would be refused and
  the account could not be listed. Set `maxResponseBytes` 8,388,608 (the most the contract allows) on `listObjects`, `getObject` and
  `findByMarker`, and on any other list whose page of the greatest rows can pass 1 MiB (say how you worked it out). This is a limit of
  ours, not a vendor fact: the build fixtures change for this one member without a vendor's sentence; name them under `Fixtures changed:`.
- Look for the same thing written twice in `src` and merge it; look for exports nobody uses and remove them.
- The report lists under `Open points:` every open point of the earlier reviews and what became of it.

## Done when

- `node autobuild/steps/tadl-checks.mjs kad14`, `words`, `contract` and `scope` pass
- `node autobuild/steps/tadl-checks.mjs tests parse-never-throws.test.ts injection.test.ts conformance.test.ts surface.test.ts account-of.test.ts` passes
- the report has `Open points:` and `Unconfirmed shapes:` (every fixture and note with `confirmed: false`, for TADLS15)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS14` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- New operations; documents beyond `docs/DECISIONS.md` (TADLS15); any call to LinkedIn.
