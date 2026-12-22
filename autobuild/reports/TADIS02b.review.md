# Review of TADIS02b

Every `expect` is right. One Meta case was missing and the test let wrong files pass; both corrected. 44 cases now (were 43),
20 tests (were 16).

## Found and changed

1. **No Meta case had the names of our own form (medium: `meta.json` is frozen from here on, as the specification of TADIS06a).**
   `meta-all-six` said "our own form", but its names are `phone_number` and `post_code`. The wire makes our form with the keys
   `phone`, `postal_code` and `message` (`QUESTIONS` in `packages/ads-wire-meta/src/leads.ts`), and its fixture `createLeadForm/build.json`
   says that no page tells whether Meta gives the key back. `phone` and `postal_code` stood in no Meta case. Added
   `meta-own-form-keys`, corrected the title of `meta-all-six`, and the test now asks for a case with these keys.
2. **`fixtures.test.ts` passed for files that lose an answer (medium).** With the e-mail of `meta-no-name-email` set to null, the
   phone of `meta-no-name-phone` set to null and an address of `meta-two-emails-by-name` in `left` as well as in its member, all
   16 tests passed: a value counted as kept when it only stood in `name`, which repeats the e-mail or the phone. Changed:
   - `name` counts for the questions for a name only;
   - new: every answer stands once, in its member or in `left`;
   - new: without a name, `name` is the e-mail, else the phone, else `Unnamed`.
   With three wrong values planted in `meta.json` (the e-mail, the double address, a wrong fallback name) three tests fail; the
   file was put back afterwards.

One line "TADIS02b (review)" in `docs/DECISIONS.md` for point 1.

## Checked, nothing to change

- `expect` of ten cases worked out by hand from Q41.1626 before looking at it (the brief asks for eight), then all cases
  compared with a mapper written for this review from the requirement and the rules in `read.ts` (outside the repository): no
  difference, the new case included.
- Every case the brief lists is there for both platforms; `lead` has the members of `WireLead`; page and date of each source
  equal those of the wire fixture; no real person, address or number; nothing of TADK, TADH or TADS.
- The deviations of the builder's report are true. No vendor page was read by the builder or by me: only npm and GitHub are
  reachable. `phone_number` and `post_code` therefore stay names from Q41.1626, not confirmed for Meta.

## For later steps

- TADIS06a: `read.ts` says that an e-mail address is not set in lower case, and the brief of TADIS06a says "Reuse
  `normalizeEmailKey`", which does that. No fixture has capitals in an address, so no test decides it. "Kept as written" (the
  brief of this step: "literally") means: use the function to check the address, store what the person wrote.
- TADIS06a: no case has an answer of blanks only, or an address with blanks around it. The builder there has to choose; a name
  of blanks only should not become the name of a record.

## Commands

- `pnpm test packages/server/test/advertising/leads/fixtures/fixtures.test.ts`: 20 passed
- `node autobuild/steps/tadi-checks.mjs free`, `scope TADIS02b`, `report TADIS02b --no-verify 'Rule 14:' 'Provides:'
  'Sources:'`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- No `pnpm verify`, as the brief says.

Changed after the full run:
- `packages/server/test/advertising/leads/fixtures/fixtures.test.ts`
- `packages/server/test/advertising/leads/fixtures/meta.json`
- `docs/DECISIONS.md`

No frozen contract file was changed by the step or by this review.
