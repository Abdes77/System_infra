# TADCS08 · The simulated platform takes results

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. It may be built beside TADCS09c; they own no file in
  common but `docs/DECISIONS.md`. **Written before that merge**: first run `node autobuild/steps/tadc-checks.mjs names`: it
  prints what TADCS01 found to differ; the merged code wins over this brief. A behaviour that is missing: `STATUS: BLOCKED` with
  the exact text, never a stand-in.
- Requirements: Q41.1727. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1727`

## Outcome

The five simulated platforms take targets, ties and results the way the notes of their wires say, count what they took, and tell
only what the real one would tell.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.25 4.26 4.31 4.32 4.33 5.wire-shape` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1727
- autobuild/SPEC.md "What the five wires do with results"
- `packages/server/test/advertising/sim/` (its frame, fates, world, one platform file)
- `WIRE_NOTES` of `sendResults`, `listConversions`, `createConversion` in the five `packages/ads-wire-*/src/notes.ts`; their
  fixtures
- for the tie: `git show origin/claude/specs-bindings:autobuild/specs/TADL2/SPEC.md`, Q41.1597 and the line `tieConversion` of
  Q41.1586 (or the merged `packages/ads-wire-linkedin/src/tie.ts`)

## Owns

- `packages/server/test/advertising/sim/results.ts`
- `packages/server/test/advertising/sim/results.test.ts`
- `packages/server/test/advertising/sim/{wire,platform,google,meta,microsoft,tiktok,linkedin}.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `sim/results.ts` adds the three operations to TADS's simulated wires; the platform files get one line each. It hashes nothing
  itself: the test reads which kinds of ids came, and the plain e-mail a request would never hold is searched for in the bytes.
- **Traits, each switchable and each with a test, on and off.**
  - Google: the same key in the same target replaces value and currency and counts once, in another target it counts again; one
    bad event refuses all, the others `not_processed`; a target younger than 6 hours: "too new"; terms not accepted.
  - Meta: one dataset; event name and id once within 48 hours, later twice; a wrong count; every error of a request on every
    entry as `unknown`.
  - Microsoft: the name is the id, unique over all accounts of the manager; `5615` for 2 hours; click id with time once, the
    first wins; hashes only: **twice when they come again**; an error that names no entry while some were taken; a paused goal
    that no list shows.
  - TikTok: `crm:` sets, lead id needed, once within 48 hours.
  - **LinkedIn: the simulated binding's extra `tieConversion { adGroupId, conversionId }` → `{ id }`**, an `effect: 'change'`
    that may be repeated. A new rule ties by itself at most 200 campaigns that exist then. **A result of a campaign that is not
    tied is taken without an error and not counted**, and stands in `untied`, **by the campaign of the click or lead, which the
    simulator knows even when we do not**; one that came from no campaign counts. The tie can be lost before and after, slow,
    and refused by class. A repeated result is once counted twice and once not, by seed; `batch_rejected`.
  - A connected Google account can hold conversions of the customer's own that `listConversions` does not show (website actions)
    and upload ones that it does; the simulator keeps by which target the account bids.
- Fates of the frame hold for all these operations: lost before, lost after, slow, refused by class; and an outage: every
  request `transient`, or `billing`, between two instants.
- `counted(platform)` → what it counted, by key, target, account, value, with the ids it got, and `untied`: **the truth, for
  tests only**; no product code can reach it.
- **Verify again once TADL2 is in `main`** (not needed for this step): input, answer and errors of the real extra against this
  one.

## Done when

- `results.test.ts`: one test per trait, on and off; the same seed gives the same answers
- the simulated wires pass the conformance test the real ones pass, for the three operations, where TADS runs one
- every line of the spec's table is named in a test, but the two on newer campaigns at LinkedIn, which the tie replaces
- these pass: `node autobuild/steps/tadc-checks.mjs needs tads tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/sim/results.test.ts`, `node autobuild/steps/tadc-checks.mjs scope TADCS08`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Product code. The measurements (TADCS16a, 16b).

## Review

By an agent that did not see the work, on Opus at high effort. Where is it kinder than the notes of the wires say? Make it as
hard. Try to make it count something twice, or leave an untied result out, without `counted` showing it. Do not run the full
`pnpm verify` (section 1).
