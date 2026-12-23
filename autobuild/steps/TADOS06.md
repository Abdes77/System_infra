Mark: **after TADG, TADB**. Needs `packages/ads-wire-google` and `packages/ads-wire-microsoft`; the wires of LinkedIn, Meta and
TikTok are in `main`. Merged code wins over the names here and in the spec (contract section 3).

# TADOS06 · Version ends and error codes

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1931 Q41.1910`
- After: TADOS01
- Beside: TADOS05, TADOS07, TADOS10 (no dependency between them, no file in common; contract section 1 on the full run and on
  decision lines)

## Outcome

Staff learn when the version of a platform's API we use ends, and a vendor's error code reaches our index only in a form that cannot
carry a person's data.

## Read

- `autobuild/steps/TADO-contract.md`
- `apiVersion` and `apiVersionSunset` in `packages/ads-wire-*/src/{constants,registry,index}.ts` (`grep -rn apiVersion`)
- `packages/ads-wire-*/src/errors.ts`, and the words other files emit (`grep -rn "code: '" packages/ads-wire-*/src`, `refuse.ts` of
  TikTok)
- `docs/research/advertising-wire-linkedin.md` lines 60 to 100
- `.dependency-cruiser.cjs` (the line `packages/server-admin`), `docs/HOWTO.md` "Follow a new TikTok API version"

## Owns

- `packages/server-admin/src/advertising/versions.ts`, `error-codes.ts`
- `packages/server-admin/test/advertising/overview/versions.test.ts`, `error-codes.test.ts`
- `packages/server-admin/package.json` (the five packages as `workspace:*`), `pnpm-lock.yaml` (`pnpm install`), the line
  `packages/server-admin` in `.dependency-cruiser.cjs`

## Do not change

- `packages/ads-wire-*`: a missing word is added to our list, never to a wire.

## Interfaces and what is settled

- Provides `ADS_VERSIONS: Record<five, { name; endsOn: string | null }>`, `versionEnd(platform, facts, today)` → `{ name, endsOn,
  daysLeft, checkedAt }` (the earlier end wins; staff's counts only for the version in the code), and `indexErrorCode(platform,
  code)` → the code or `other` (Q41.1932, TADOS09, TADOS13, TADOS15 use them).
- The forms are those of Q41.1910. Two facts of the code in `main`: LinkedIn's wire has **no table of codes**, it passes on the
  vendor's own word, `serviceErrorCode` or the bare status (`404`), so its closed list is written here from the research document
  and the wire's literals; Meta's codes are `<code>` or `<code>/<subcode>`, and its tables are not exported, so our copy is compared
  with the source by the test.
- The packages are imported for two constants only; nothing of a build function is called.

## Done when

- `versions.test.ts`: the five versions equal the packages'; an end entered by staff for another version does not count; days left
  over a year's end, today and after the end; a spy proves that no build function is reached
- `error-codes.test.ts` reads the source files of the five wires and finds every literal code covered; a phone number (7 to 15
  digits, with and without `+`), a 15-digit id, a word with a space, 101 characters and an empty text give `other` on every platform
- `pnpm check` and `pnpm check:licences` pass with the new dependency lines; the bundle of the client app does not change (no app
  imports the package)
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS06`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- The alert rules (TADOS15), `platforms.setFacts` (TADOS14).

## Review

By an agent that did not see the work, on Opus at high. Try to get a person's number, an account id or a name through
`indexErrorCode` on each platform; LinkedIn first, because its wire passes on the vendor's own words. No full `pnpm verify` unless
you changed product code.
