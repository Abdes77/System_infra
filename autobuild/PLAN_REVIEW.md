# Plan review of track TOBX

Answers to the warnings of `node autobuild/ab.mjs validate`.

- **No step of kind "harden".** The track is three small additions to the request path. The
  security judgment sits in the reviews: TOBXS02's opus-high review is the independent review of
  the limiter in front of every tenant's open routes (shared counts per address, key from the
  mounted prefix, no read before the refusal, `x-forwarded-for` trust). TOBXS04 adds a K1 case
  proving the readiness answer holds nothing of a tenant. A separate harden pass would re-read
  the same 300 lines.
- **The last step is "docs", not "accept".** The owner asked for the documents step last
  (17 December 2026), so the build report is written from the acceptance readings. TOBXS05
  (accept) measures every KPI (K1, KX1, browser suite), and TOBXS06 only writes documents under
  `protect` of all code.

Independent review (`docs/REQUIREMENTS.md` section 12): required for TOBXS02, judged honestly as
touching the shared request path of open routes for all tenants; its step review (opus, high, a
fresh agent that did not see the work) is that review. Fable is not used; the track session
writes the owed line in `autobuild/FABLE_OWED.md`. TOBXS04 is not a change to isolation, sign-in
or permissions: it reads no tenant row, answers codes only, and K1 covers it.

Corrections to the spec's paths and commands (the requirement is unchanged):
- TOBXS01: the spec's `pnpm test packages/server/test/adapters` is narrowed to the new
  `test/adapters/scrub.test.ts` (the folder's other files test the mail and object stores), plus
  the existing F-12 test in `test/security/` and the TOBS01 envelope test.
- TOBXS02: the HOWTO line moves to the documents step (owner, 17 December 2026).
- TOBX readiness is split in two steps (TOBXS03 rules, TOBXS04 route): the step ids run to
  TOBXS06, not TOBXS05.
- KX1: `pnpm test packages/server/test/health` (rules in `readiness.test.ts`, answers in
  `ready-route.test.ts`), not one file.
- The source's `LONG_OPAQUE` rule is adapted: a pure hexadecimal run is kept, because the frozen
  F-12 test keeps a 32-character hex string.
