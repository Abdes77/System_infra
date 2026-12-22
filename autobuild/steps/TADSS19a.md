# TADSS19a · The terms and their text

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: every free step.
- Requirements: Q41.1140. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1140`

## Outcome

The version of the terms a tenant accepts, their text, and the rule that nobody can accept them in production before a lawyer has
checked them exist, ready for the switch (TADSS19d).

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/connectors/text.ts and its locales/en.json (the pattern of a module's own catalog)
- docs/HUMAN_TODO.md lines 1061 to 1080 (41-10, 41-11)
- docs/design/part-41.md lines 342 to 376 (what is charged, refunded, carried over)
- .env.example: the comments around one optional variable; packages/server/src/domain.ts (how "production" is decided)

## Owns

- packages/server/src/advertising/core/terms.ts, text.ts, locales/en.json
- packages/server/test/advertising/terms.test.ts
- .env.example: `ADVERTISING_TERMS_READY=` with its comment

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `termsVersion(feeBp: number): string` is `<TERMS_NUMBER>.<fee in basis points>`; `TERMS_NUMBER` a constant with the comment "raise
  it with every change of the text". `termsReady(env = process.env)`: true outside production; in production only with
  `ADVERTISING_TERMS_READY=1`. A missing variable never stops the app from starting.
- `advertisingText(key, vars)`: as `connectors/text.ts`; a missing key or value throws.
- The text (`terms.*`, plain English, about 400 words, marked in the catalog's first entry as not yet checked by a lawyer): we
  advertise in the customer's name on the platforms; budget a month, prepaid, plus the fee in per cent and tax; what is not spent
  carries over or is paid back with its fee; later charges to the same card until stopped; we may refuse or pause; an unpaid
  workspace is stopped; what happens to the accounts at the end; and the two texts of LinkedIn ("not political advertising", no
  discrimination). "You never pay more than your budget and the fee." No promise of results, no name of a tenant, no legal citation.
- docs/HUMAN_TODO.md is not touched here (TADSS33 adds the lines).

## Done when

- `terms.test.ts`: versions; ready in test and development, refused in production without the variable, accepted with `1` only;
  every key of the catalog is used and has its values; the text holds the fee given
- `node tools/verify.mjs --only check` passes (env-example)
- `node autobuild/steps/tads-checks.mjs free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/terms.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS19a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Accepting terms, `start` (TADSS19d); notification texts (TADSS27).

## Review

By an agent that did not see the work, on Opus at high effort. Read the text as a customer and as the design (4.11) and strike every
promise the design does not make. A reviewer does not run the full `pnpm verify` (contract section 1).
