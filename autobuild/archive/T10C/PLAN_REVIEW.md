# Plan review of track T10C

One round, 8 December 2026. Three read-only critics: completeness and architecture
(fable, high), step design (opus, high), model, effort and cost (opus, high). The planning
agent applied every finding; none was rejected. Round 2 was not needed: the findings were
precise and the plan validates with no errors.

## What changed

- `defaults` of block `form` is a list `[{ field, from }]` instead of the record of design 4.4,
  so the page editor's existing widgets render it and `packages/builder/src` (track T04) stays
  untouched; the deviation is recorded in `docs/DECISIONS.md` by T10CS01.
- Builder settings-form test entries for `calendar` (T10CS03), the print block list test
  (T10CS09) named in the briefs that break otherwise.
- KC1 measured as the median of five fresh mounts after a warm-up; the 200 ms limit is enforced
  only with `KC1_STRICT=1` (isolated run), so `pnpm verify` is not flaky.
- The print path split out of T10CS05 into T10CS09 (sonnet high, opus high review).
- Week start falls back to the `weekInfo` getter (Node 22); range filter includes entries that
  started before the visible range; "today" in the browser's zone; moves offered only on
  writable, matching start and end fields; a PDF button on the calendar.
- Browser suite: one day per test, Asia/Tokyo zone, a ninth test in `ar-XB`, BLOCKED rule for
  environment causes; floors at least 106 browser and 14 accessibility tests.
- Shell size (K6) checked in T10CS03 and T10CS09, not first in acceptance.
- Reviews: opus high for T10CS01 to T10CS05 and T10CS09; opus medium for T10CS06, T10CS07;
  sonnet medium for T10CS08. Opus steps climb to Fable at high on attempts 3 and 4 through the
  retry ladder; the Fable-limit rule of `autobuild/CHAIN.md` applies to those attempts.

## Answers to the validator's warnings

- T10CS03 brief over 140 lines: kept as one step as the spec's outline has it; the length is
  exact rules (field types, KC1, range filter), not extra scope; the views are one component.
- No "harden" step: the track changes no server code, tenant isolation, sign-in or permission;
  K1 and K2 are rerun in T10CS07.
- Last step is "docs", not "accept": the spec orders acceptance (T10CS07) and then documents
  (T10CS08), and T10CS08 adds lines only, proven by `pnpm verify`.
- M2 without an "integrate" step: T10CS06 (browser suites) and T10CS07 (acceptance) integrate
  the calendar steps end to end.
