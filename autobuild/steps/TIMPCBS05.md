# TIMPCBS05 · Harden: 200 generated set-ups

## Outcome

KIMP40 holds and is measured on every test run: over 200 generated set-ups no role changes beyond the rule of a new type,
no field is doubled, and a second run on the result gives no operation. What the generator finds is repaired in the code.

## Read

- autobuild/SPEC.md (requirements, corrections, KPI)
- packages/server/src/intake-setup/ and packages/server/test/intake-setup/ (all files)
- packages/config/test/gen.ts, class `Rng` (use it; write no second generator)
- autobuild/reports/TIMPCBS02.md to TIMPCBS04.md with their reviews: "Settled details"

## Owns

- packages/server/test/intake-setup/gen.ts, generated.test.ts, edge.test.ts
- repairs anywhere in packages/server/src/intake-setup and its tests, and in the shared expected file's two tests
- docs/DECISIONS.md: lines `- TIMPCBS05: ...` at the very end, under `## Final build, track TIMPCB` (add the heading if it is missing)

## Do not change

- Everything outside "Owns", above all `packages/builder/src`, `packages/config`, `templates/crm/objects`, `tools`,
  `packages/server/test/limits` and every frozen contract. The checks passed on 21 December 2026 with this folder
  added, so no shared list needs a line; if one turns out to, stop and report it.
- Do not create or import `packages/intake`, `packages/intake-files`, `packages/intake-docs` or
  `packages/server/src/intake`: other tracks build them now. `autobuild/steps/timpcb-checks.mjs`: read it, never edit it.
- Never loosen a test or narrow the generator to get a pass. A rule of an earlier brief that proves wrong is
  changed with a line in docs/DECISIONS.md that says which and why.

## Interfaces

**gen.ts**: `setupCase(seed): { layer, doc, wishes }`, deterministic. Workspaces: the CRM template and `SMALL`, each alone and with
own types and fields, overridden template objects, one to three `customize` roles with conditions and field rules of
their own, a theme or none, choice fields with 0 to 200 options. Wishes: 0 to 6 types, 0 to 60 fields, options, a look; names
drawn so that at least a third meets something that exists (same label, same key, other case, accents, other type) and that
several wishes share a name, with equal and different types; stages of one to three pipelines with shared labels and outcomes; tags;
references to existing, new and unknown types; Swedish, Cyrillic and Japanese labels; hostile text (control characters,
10,000 characters, no letter, `__proto__`, formulas); choices of 0, 1, 200, 201 options. `generator:` tests count that every feature
listed here occurs in at least 5 of the 200 seeds.

**generated.test.ts**, 200 fixed seeds (20 tests of 10, each under 5 s, the file under 30 s), titles starting `KIMP40:`.
For each case the checks read the documents before and after with their own small functions, not with those of
`src/intake-setup` (names compared by a second, separately written normalisation):
1. `applyOps` accepts every batch; `unsound` is empty; every batch has 1 to 200 operations.
2. Roles: take the rules of the new types out, and each role is exactly as before; roles with `customize` have the
   allow-all rule for each new type, the others none. Every object has at most one update over all batches.
3. Doubled: no created field stands beside a field of the same type that has the same name, would have fitted, and no
   wish uses. No option label of a field occurs twice after cleaning where it did not before. No key twice.
4. Nothing removed: every option, field, type and member of a body from before is still there and equal.
5. Second run: `proposeSetup` and `setupOps` on the result give no batch and only `map` or `leave` items.
6. A cut: publishing only the first batch and calling `setupOps` with the same items again leads to the same result.
7. Hidden fields: with some fields left out of what `proposeSetup` sees and all given to `setupOps`, 1 and 4 hold.
8. The same seed twice gives equal items and operations; inputs are not changed (deep-frozen).
9. The items after random choices of a person (`leave`, `map` to a random object, other labels, `first`) never throw; 1, 2, 4 hold.
A last test titled `KIMP40: reading` sums the three counts over all seeds, expects 0, 0 and 0, and prints one line
`KIMP40 200 set-ups: 0 role changes, 0 doubled fields, 0 operations on a second run`.

**edge.test.ts**: `large:` 5,000 fields with one label, 500 types with 20 roles, and a field per type, each through both functions and
`applyBatches` in under 5 s; batch bytes stay under the limit with 200 fields of 200 long options. Then probe what the
generator does not reach; the report's `Probed:` lists at least ten attempts with what happened, `Repaired:` each defect found
with the test that holds it, or "nothing".

**Existing code first** (builder rule 14): before writing a piece that is not specific to this product, look at
this repository, then at the installed packages, then once at the npm registry; the report's `Rule 14:` line
says what was looked for and used. (`Rng` exists; `fast-check` only if it is already installed.)

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s), `node tools/verify.mjs --only
  typecheck`, `--only lint`, `--only check` (about 1 minute each; formatting: `pnpm exec biome check --write <paths>`).
- When all is done, one full `pnpm verify` to its end. It takes 1,000 to 1,400 s here, more than one call may
  last: start `pnpm verify > /tmp/TIMPCBS05-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS05-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS05-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS05-verify.log`.
  Run nothing else meanwhile: `--only` empties `.tmp/verify`. Which files failed:
  `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** if you change a file outside `autobuild/`, run the full verify again the same way and put the
  line in your review too.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 125 'KIMP40:' 'generator:' 'large:' 'review 1:' ... 'review 7:'` exits 0
- with one rule broken on purpose (for example: roles updated once per type; matching without round 1) the generated tests
  fail; try at least three, restore, and list them in the report under `Probed:`
- `pnpm test packages/builder/test/schema-editor/intake-type-ops.test.ts` passes
- `... types`, `... pure`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has `KIMP40:` with the printed line and the time of the file, `Probed:`, `Repaired:` and the `Verify:` line

## Out of scope

- New behaviour that no requirement names; documents and docs/KPI_LOG.md (TIMPCBS06).
