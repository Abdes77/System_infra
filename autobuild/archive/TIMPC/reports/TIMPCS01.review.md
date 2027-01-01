# Review of TIMPCS01

Four problems found and repaired, all in `packages/server/src/intake/setup-wishes.ts`.

1. **High: the size limit counted fewer bytes than the table will.** The table of TIMPCS02 checks `octet_length(wishes::text)`, and the text of a
   `jsonb` has a space after each `:` and `,`. `wishesOf` counted `JSON.stringify` without them, so a large plan with many short options passed here
   and would have been refused by the table at every save. It now counts the stored text. Test: `limits: counts the bytes as the column of the
   wishes does, with the spaces of jsonb`. One line in `docs/DECISIONS.md`.
2. **Medium: stages were missed on a platform whose stage ids are the labels.** Where the stage field also lists its options, a tie between ids and
   labels counted as "held by id" and the column was skipped: no stage role, no outcomes, and the pipelines counted as passed over. A field that lists
   its options is now judged by labels. Test: `platform: finds the stages of a platform whose ids are the labels, in a field that lists them`.
3. **Medium: very many stages threw.** 200 pipelines of 1,000 stages ended in `RangeError: Maximum call stack size exceeded` (`unshift(...options)`);
   the brief says source info never throws. Test: `limits: takes more stages than a call takes arguments`.
4. **Low: slow at the limits.** The names of all stages were made anew for each choice column: 1.4 s before the change for 200 columns and 10,000 stages
   (TIMPCS08 wants a whole `propose` under about 2 s). They are now made once per table. No time test was added, and the time after the change was not measured.

The three new tests were run against the builder's code and failed there; they pass now.

Checked without a finding: the counts against `needsOf`, `placesOf` against `wishKeys`, `before` (D36), tags, the order of the limits, hostile labels and
`__proto__`, the wrong shapes (each asserted by itself), `template-setup.ts`, the registration in `apps/client/server/index.ts`, and the deviations the builder
named, which are reasonable and recorded. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

Not a defect of this step, for TIMPCS04: a pipeline that stands twice in the source info (pages of an older read left behind) gives its stages twice, the
second time with a key ending in `~2`. From the documented matching by label, `intake-setup` should join them; that was not run.

Ran: the gate's form of the "Done when" tests (`43 tests passed`, `timpc-checks tests ok`); `grep -q 'setTemplateSetup(' apps/client/server/index.ts` (exit 0);
`node autobuild/steps/timpc-checks.mjs static` (typecheck, lint and check exit 0). No whole `pnpm verify`, as the brief says.

Verify: tests of the changed parts, typecheck, lint, check exit 0

Changed after the whole run:
- packages/server/src/intake/setup-wishes.ts
- packages/server/test/intake/setup-wishes.test.ts
- docs/DECISIONS.md

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/PLAN_REVIEW.md`
- `autobuild/steps/timpc-checks.mjs`
