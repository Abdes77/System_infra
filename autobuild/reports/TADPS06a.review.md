# Review of TADPS06a

One defect is fixed: the check let through conditions that hold never or always. Everything else matches the brief.

Reviewed on: Opus

Changed after the full run: `packages/server/src/advertising/policies/format.ts`, `packages/server/test/advertising/policies/format.test.ts`

`docs/DECISIONS.md` has one new line. No frozen contract file, no case and no helper of the cases changed. `RULE_SET_1` and its hash are unchanged.

## Found and fixed

1. **Medium: a condition could hold never or always, and pass.** `evaluate` does not throw when a name is compared with a value of another type; it reads the name as missing. So these passed:
   - `stop_waste` with `wasteful` eq `"true"`: never holds. The brake is on in the set and stops nothing, which goes round `always_on`.
   - `stop_waste` with `wasteful` ne `1`: always holds, so ad groups that are not wasteful are paused too.
   - an emptied list of parts: `or []` never holds, `and []` always does.
   - two constants, `1` eq `1`.

   The builder's report names the first kind and leaves it to the reviewer. The check now answers `when` for a comparison of two types, a comparison that reads no name, and an empty list. This is stricter than the brief, which asks only that `evaluate` does not throw. All 142 cases of `rule-sets.json` still pass. Test: "refuses a part of a condition that would hold never or always", 15 conditions, each through `checkRule` and `checkRuleSet`.

## Rule sets that should not pass

Tried on rule set 1 with a script, a larger or more frequent raise first.

- Refused before and after the change: `maxShift` 0.5; `maxShift` 0.2000000001; `minDay` 1; `raiseGapHours` as a parameter; `everyDays` in `then`; the rule of `move_budget` under `keep_course`; an own `__proto__` in `then`; an own `__proto__` in `rules`; an extra member in `when`; an extra member in an operand; a list for `params`; null for `window`.
- Passed, now refused and in the tests: `or []` and `and []`.
- Passes, left as it is: `state` ne `"\u0000"` (see "Left as it is").

No set made a raise larger or more frequent.

## Checked by reading, no change needed

- The ranges, whole numbers, own values and rows against the tables of Q41.1310 and Q41.1311; the names of `varsOf` against Q41.1315.
- `minPoints` against `window`, given or filled in; unknown members and prototype names; the order of the problems; `not_cleared` and `always_on`.
- The answer is a new object, and values that cannot be read end as `shape`, without a throw.
- `cases.test.ts` keeps its assertion. The import rule, `package.json`, the lockfile and `docs/ARCHITECTURE.md` agree with each other. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Left as it is

- A condition that contradicts itself over names (`wasteful` and not `wasteful`), or is wide on purpose (`campaigns` at least 0), passes. The check judges the form, not the sense.
- For TADPS06b: a text in a condition may hold the character U+0000, which PostgreSQL refuses in `jsonb`. Such a set would fail when it is stored, with a database error and not a problem of the check. I did not try this against the database.

## Commands run on the final code

- `node autobuild/steps/tadp-checks.mjs tests` with `format.test.ts`, `defaults.test.ts` and `cases.test.ts`: 180 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen` (495 cases compared), `attacks --step TADPS06a`: ok each.
- `pnpm install --frozen-lockfile` and `pnpm check:imports`: ok.
- The full `pnpm verify` was not run, as section 1 of the track's contract says for a reviewer.
