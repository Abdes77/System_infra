# Plan review: track TIP1

Three independent critics read the plan of 24 December 2026 (15 steps). The coordinator settled where they differ; each claim was checked against the code before it was applied. All 31 findings are applied, four of them with an addition or a limit.

## Settled where the critics differ

- **Models.** S02, S04 and S07 build on sonnet at medium instead of the outline's opus at high; every review stays opus at high. S01 stays opus.
- **Exception, recorded: S03 and S05 stay on opus at high.** Together they are the guard for everything a pack may never do (amounts, rates, addresses, more than data), and the sections of nine later parts rest on them.
- **KIP1 `wrongReason`** compares the whole expected answer (`issues: [{ path, code }]`); the attempts of S11 have the same shape.
- **S12** stays one step, stands directly after S07 and may rename in `packages/industry-packs/src`, with the test.
- **`main`** is merged by the track session before S14, which checks it as a precondition and never merges.
- **One full verify per build step** stays (COORDINATION.md section 7); the sentence in `autobuild/SPEC.md` is corrected. No steps are merged.

## Applied

| Finding | Where | Checked against |
| --- | --- | --- |
| 1 exit handler that writes the reading, 2 `--no-write` | S15; gates of S13, S14 | tried on this Node: `process.exit(0)` after `exitCode = 1` exits 0, with an `exit` handler it exits 1; a promise that never settles reaches the handler too |
| 3 `UNIT_FIELDS`, 4 mutable result types, 5 bundle prints nothing | S01, S07, all bundle checks | design 48, 3.2; `FieldBody.options` in `packages/config/src/contract.ts` is a mutable array |
| 6 `{{` and invisible characters, 7 `Object.hasOwn` and `__proto__`, 8 no time on the clock | S02, S05, S11 | `z.record` of zod 4.6.7 drops an own `__proto__` and answers success |
| 9 neutral fields and `'*'`, 10 `checkedBy`, 11 only `url` is left out, raw walk, `sections/issues.ts` | S03 | parts 49, 55, 57 on `origin/claude/parts-49-53-55-57-design`; `checkPostKind` in part 58 |
| 12 naive second matcher | S04 | |
| 13 addresses anywhere, 14 budget, `before` and `refs` copied too | S05, S11 | |
| 15 `measure`, `measureUnit` | S06 | |
| 16 notes for TIP8 and TIP12 | S07 | `unknown_option` in `packages/formula/src/check/resolve.ts` |
| 17 no comparison of the JSON form | S08 | |
| 18 protected source, 19 wide chassis pattern, 20 fact ids, sources opened, item TIP1-2 | S09, S10, S14 | |
| 21 `demo` with a record of texts, `defineProperty`, `measureUnit` | S11 | |
| 22 locales and dictionaries, 23 areas and floor, 24 counts, 25 selftest 60 s | S12, S13 | `packages/i18n/locales/en.json` has no hit today; `packages/intake/dictionaries/sv.json:347` has one; about 2,340 files are read |
| 26 table of changes with a least number per pack | S13 | |
| 27 one second full run at most, findings `TIP1-F<step>-<n>`, 28 a log per step, 29 one test run per gate | all | COORDINATION.md: a test that fails now and then is a finding, never a retry until green |
| 30 `pnpm lint`, `pnpm check`, floor 79,000 tests, 31 the sentence on the apps | S14 | 79,653 tests passed at the last recorded full run (`docs/BUILD_REPORT.md`) |

## Applied with an addition or a limit

- **10.** The codes of a pack are a closed list, so a foreign code of `checkedBy` becomes `format` and stands in a new optional member `PackIssue.detail`; without it the reason would be lost.
- **11.** In the walk over a raw value (after a failed parse) an object that `outsideLink` itself accepts counts as accepted; else a good link beside a fault would be reported as an address.
- **13.** Values that have the closed form the format gives them (keys, ids, patterns, roles) are not looked at: a role such as `crm.sales` has the form of a host name and every role set would be refused.
- **28.** The report line `Verify: exit 0` stays beside the log, because COORDINATION.md section 7 asks for it. `.tmp` is not in git: if the machine is replaced between build and review, the log is gone and the full verify has to be run again.

## Not applied

Nothing. Found while checking: `packages/db/online` holds `.ts` files and no `.sql`; the plan had said `.sql`, and with finding 23 the check would have failed there. S12 reads both.

## Warnings of `validate`

- TIP1S02, S03, S04, S05, S06, S07, S08, S11, S12, S13 (one warning each): `package.json`, `tsconfig.json` and `test/imports.test.ts` of the package do not exist yet; S01 makes them and no later step may change them.
- TIP1S15: the package as a whole does not exist yet and this step may not touch it.
- TIP1S09: `src` and `test/shipped.test.ts` are made by S01 to S08; a step that writes a pack may not change them.
- TIP1S10: the same, and `packs/vehicles.json`, which S09 makes.
- No step of kind `harden`: S11 (forty attempts), the random inputs of S05 and KIP1 are that work; the package has no server, session or stored data to harden.
