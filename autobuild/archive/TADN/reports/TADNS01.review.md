# Review of TADNS01

One small problem found and fixed. No problem in `src`, the shared lists or the lockfile.

## Found and changed

1. **Low, `packages/ads-signals/test/source.test.ts`: a wrong finding on text.** A list inside a choice,
   such as `b ? ['process'] : []`, was read as the computed member `{ ['process']: … }`, because only the
   `:` after the bracket was looked at. The brief says text inside strings must not cause a finding
   wrongly. The bracket now has to follow `{` or `,` as well. Two assertions were added to the
   existing test "tells the text of a list or a choice …": the choice gives no finding, and
   `{ ['toFixed']: 1 }` still gives one. The first form gave a finding before the fix. The other rules
   of the guard are unchanged.

## Checked

- `src` against Q41.202, Q41.203, Q41.210 and contract sections 1 and 3: types word for word, eleven type
  exports and `DEFAULTS`, ranges, order and paths of refusals, `-0`, the 2^52 border, day check.
- Whether the tests notice wrong code: 14 single changes to `check.ts`, `number.ts` and `day.ts`, each run
  against `basics.node.test.ts`. 13 failed the tests. The one that passed removes `Number.isFinite` from
  `finiteAt`; it changes nothing while both limits are finite, as in every present call. `src` was put back
  and compared equal to its copy.
- The source guard with about 30 further inputs (division or regular expression, templates, quoted
  members, aliases of `Math` and `Date`, `sort` forms). Only the problem above came out.
- Shared files: one entry each, as the brief says. `simple-statistics` 8.0.0 has no dependencies and its
  Poisson does use `Math.exp`. `autobuild/SPEC.md` and `autobuild/steps/**` are not changed by the step.
- No frozen contract file changed. No file was copied from outside the repository, so no `THIRD_PARTY.md`
  row is needed.

## Known limits left as they are

The two in the builder's report (a regular expression directly after `)` or `}`; `sort` passed on without a
call). Also, `const { parseFloat } = Number` is not refused, although `Number.parseFloat` is. Q41.210 does
not name either, and present code uses neither.

## Commands

- After the change, exit 0 each: `tadn-checks.mjs package`, `round6`, `exports DEFAULTS`,
  `tests imports.test.ts:6 source.test.ts:12 basics.test.ts:40 basics.node.test.ts:40` (300 tests),
  `files TADNS01`, `report TADNS01 Reuse: Rule`; `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check`.
- Before the change, exit 0 each: `pnpm install --frozen-lockfile`, `pnpm check:licences` (the change touches
  no dependency).
- Full `pnpm verify`: not run by me. Contract section 6 asks for `proof TADNS01 --amend` instead when only the
  package changed; it exited 0 and `autobuild/reports/TADNS01.verify.json` holds the amended hash.
