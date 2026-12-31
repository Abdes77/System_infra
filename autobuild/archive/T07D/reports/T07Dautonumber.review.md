# Review: T07D close, number patterns over hidden fields

Independent review (permissions change, docs/REQUIREMENTS.md section 12). The reviewer did not
write the change. Reviewed: the uncommitted working tree of branch `claude/final-build-t07d`
(`git diff HEAD` plus `packages/server/test/procedures/number-pattern-access.test.ts`).

## Verdict

**Approved, with two fixes made in the working tree** (below). After the fixes the change does
what it says: a field whose `autoNumber.dateFieldId` or `perFieldId` names a field of its own
type that is hidden from the user is hidden from that user too, on every read path that goes
through the effective policy, and neither the number, the hidden value nor the hidden field's
id reaches that user through `config.resolved`.

## What was checked

- `effectivePolicy` (`packages/records/src/formula/classify.ts`): the number branch runs inside
  the existing fixpoint, so a computed field over a hidden number is hidden in turn, and a
  number dated by a computed date over a hidden field is hidden even when it comes before that
  computed field in the list (the `changed` loop repeats). It only adds to `hidden`, never to
  `readonly` for numbers, and applying it twice changes nothing. `systemPolicy()` hides nothing.
- Shortcuts: a schema with no computed field and no number pattern still returns the plain copy
  without a walk; a schema with number patterns only walks without `plansOf`
  (`packages/records/test/store/computed-kpi.test.ts` "no cost without formulas" still passes:
  `plansOf` and parses stay at 0 on a schema without formulas).
- `resolveConfig` (`packages/config/src/resolve.ts`): `hasFormulas` counts a pattern that names
  a field, so the effective policy is applied to such a stack; the listed field bodies, the
  `access.when` opacity (P.hidden is the effective one), `labelFieldId` and the formula-place
  filter (`formulaReadsHidden` is given the effective policy) all follow from it.
- Read paths: every server path reads the effective policy. `accessFor`
  (`packages/server/src/context.ts`) makes it effective for requests, member jobs
  (`recipientAccess`), print, CSV export and import, `device.open`; `createRecordStore` applies
  it again for every store (get, list, filter, sort, totals, labels, search, history, create and
  update results through `visibleValues`); `formulas.plans`, the workflow editor and the
  workflow publish check use `effectivePolicy` explicitly. A workflow run as a role uses the
  built service policy for its formula env, but reads the record only through its store, which
  is effective, so the hidden number reaches the run as blank, never as its value. The number is
  still assigned on create (the store gives it), and a create's result is filtered by `H`.
- Over-hiding: the administrator and a role that sees the inputs see every number with its
  pattern as stored (config test, server control case on both storage settings).
- Tests: the three changed or new suites fail without the fix (stashed `classify.ts` and
  `resolve.ts`: 3 of 16 in `resolve-computed`, 1 of 24 in `classify`, 16 of 18 in
  `number-pattern-access`), and they check values (the hidden date's year `2019`, the number
  `R-0001`, the ids in `JSON.stringify` of the result, the CSV text), not only counts.
- Contract texts: the sentences appended to `docs/contracts/configuration.md` §5.8 and
  `docs/contracts/permissions.md` §3.10 are additive only (a word diff removes no word), and
  match the code after fix 1 below (permissions.md says "a field of its type"). The two
  `- CONTRACT` lines at the end of `docs/DECISIONS.md` carry the sha256 of each file, equal to
  `tools/contract-frozen.json` and to `sha256sum` of the files. No file under any `test/contract`
  folder changed. No test or check was weakened (the only removed test lines are two imports
  widened by this review).

## Found and fixed

1. **Over-hiding past the contract.** The walk hid a number when `dateFieldId` or `perFieldId`
   named a hidden field of *any* type (`ownerOf.has(id)`). The store reads both members on the
   record's own values (`patternDay`, `nextPatternNumber` in
   `packages/records/src/store/numbering.ts`), so a field of another type never reaches the
   number (it is dated by creation), and permissions.md §3.10 as appended says "a field of its
   type". Now only a field of the number's own type counts (`ownerOf.get(id) === type.id`).
   Test: `classify.test.ts`, "number patterns alone are no formula work, and only a field of the
   number's own type counts" (`by_line` dated by a hidden field of `invoice_line`, and the
   `invoice_line` type unreadable, add nothing). It failed before the fix.
2. **Performance regression in `resolveConfig`.** Since `hasFormulas` now counts number patterns,
   a stack whose only formula-like settings are number patterns built `formulaReadsHidden`, which
   called `plansOf` at once, though no question is ever asked of it on such a stack (it is
   asked only for defaults, show-when conditions and rules). `formulaReadsHidden` now plans on
   its first question. Test: the same case counts the calls of the real `plansOf` (a passthrough
   `vi.mock`): 0 through `effectivePolicy` and the construction of `formulaReadsHidden`, more
   than 0 at the first question. It failed before the fix ("plansOf calls: expected 1 to be
   +0"). The same case also proves the fixpoint for a number dated by a computed date over the
   hidden date, placed before that computed field.

The `docs/DECISIONS.md` note of this change (not yet committed) was brought in line with both
fixes.

## Noted, not changed

- A number whose `dateFieldId` is set but whose pattern has no date token (or which has no
  pattern, so T03's counter numbers it) is hidden with the date although the date does not reach
  it. This is a conservative choice on odd configurations, stated plainly by both contract
  sentences; left as is.
- `pages` in `config.resolved` are sent as stored (configuration.md §5.9), so a page block that
  names a hidden field's id still names it; this holds for every hidden field and predates this
  change.
- The staff upgrade check (`packages/server-admin/src/config/upgrade-check.ts`) judges workflow
  formulas with `hiddenFor(holder)`; whether that holder is effective was not part of this change
  and it sends no record data.

## Commands

| Command | Exit |
| --- | --- |
| narrow suites before the fix (classify.ts, resolve.ts stashed): resolve-computed, classify, number-pattern-access | 1 (20 failures, as expected) |
| `pnpm exec vitest run` resolve-computed, classify, number-pattern-access, store/numbers, permissions matrix part-07d, isolation/formulas, store/computed-kpi | 0 (7 files, 362 tests) |
| `pnpm test:contract packages/config/test/contract` | 0 (5 files, 345 tests) |
| `node tools/checks/frozen.mjs` | 0 (52 frozen files match) |
| `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` | 0 |
| `pnpm kpi:k1 --gate` | 0 (0 leaks, 1543 cases) |
| `pnpm kpi:k2 --gate` | 0 (12359 of 12359) |
| `pnpm verify` | 0 (830.8 s) |
| `node tools/checks/frozen.mjs --reviewed` | 0 (52 frozen files match and are reviewed) |

`autobuild/kpi.json` was not changed by the KPI commands.
