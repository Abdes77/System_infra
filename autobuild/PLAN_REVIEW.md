# Plan review of track T14C

One round, three read-only critics in parallel on Opus at high: completeness and architecture
(on Opus instead of Fable, owner rule of 9 December 2026), step design, and model, effort and
cost. The planning agent applied the findings below; `node autobuild/ab.mjs validate` is valid.

## Applied

1. `models` is haiku, sonnet, opus. Fable is left out so the retry ladder never reaches it,
   following T14P, T15T and TOBS. `max_attempts` is 3, because with no Fable tier a fourth
   attempt would repeat opus/high.
2. `RATE_CLASSES` is added to the vocabulary, with a compile-time equality check against
   `RateClass` of `@erp/tax`.
3. Layers carry the optional `codes`, `exemptions` and `taxClasses` of design P3, merged by
   key. A pack that extends a layer of another regime is refused.
4. `resolveLayers` drops a layer's `foreign` entries for the pack's own country. Without this
   the real `se` pack would be refused once the EU layer lists SE.
5. OSS codes are `OSS_<CC>_<ABBR>` with STD, RED, RED2, SRED, PARK, ZERO and NONE, so they fit
   the 12-character tax-code column of parts 15 and 18. This departs from P4; T14CS06 writes
   it in DECISIONS.
6. A malformed `day` makes every lookup throw `RangeError`. T14CS06 decides and tests this.
7. T14CS07:
   - The three-argument `evaluateTaxReport` follows P5 and is recorded.
   - The fixtures are checked against the schema.
   - It is documented that `XA` is not an EU country.
8. The schema-agreement and conditions tests have node twins.
9. `bs.untaxed` allows liability or equity. The missing `role_kind` check is named as not
   verified.
10. Fixture data is importable only from `src/testing.ts`.
11. Exemption-code rules apply only under `eu_vat`.
12. Protect lists are completed. Timing is measured in a T14CS08 plan check, outside verify.
    T14CS08 runs at opus/high for build and review, and T14CS02's review is opus/high.
13. T14CS04 cannot edit the validator, and its agreement-predicate guidance is expanded.
14. T14CS09 (acceptance): on failure it reports BLOCKED. The orchestrator then chooses to block
    or replan, never a retry on another model.

## Not applied

- Splitting T14CS03 and T14CS07. The step ids of the spec are kept, and both run at opus/high.

## Warning answered

- `ab.mjs validate` warns that the last step is `docs`, not `accept`. This is intended:
  CHAIN.md step 3 puts the document refresh after the acceptance run.

## Fable owed (owner rule: Fable waits)

These go into `autobuild/FABLE_OWED.md` at closing:
- The completeness critic of this plan review: done on Opus.
- T14CS06 and T14CS07: money-critical rates, OSS codes and tax-report arithmetic. The planning
  guide gives them a Fable review; they are reviewed on Opus at high, and a Fable second look
  is owed.
