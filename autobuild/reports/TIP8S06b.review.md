No changes needed.

# Review of TIP8S06b: Several pins in the stores

Reviewed: `git diff 159a9c8a64 ff2be3200b`. No file was changed by this review (this report apart), so `pnpm typecheck`, `pnpm lint`, `pnpm check` and the whole `pnpm verify` were not run again. The builder's log `.tmp/tip8s06b-verify.log` ends with `verify: ok in 3798.9 s` and `TIP8S06b verify exit 0`.

## What was run

- The vitest command of the gate: exit 0, 2410 passed, 0 failed, 0 skipped.
- Counts by title: `pin issues:` 11 (7 wanted), `stored: storage 1` 8, `stored: storage 2` 8. Slowest test of `stores.test.ts`: 226 ms.
- `node tools/checks/frozen.mjs`: `frozen ok: 60 frozen files match the manifest`.

## What was checked in the code

- **Order of clause 7.16.** `layersToPin` refuses the number, then an unknown version, then what `pinIssues` finds: template twice, two bases, order, pin gone, older version. `stale_base` still comes before the pins and `note` after them. Both stores call the one function; the published pins are those read under the lock of the state row.
- **Odd input.** A pin that is null, has an id of another form or a version that is no whole number becomes `unknown_template_version`. Upper case ids cannot pass as a second template (`ID_PATTERN` takes lower case only). `layer_versions` answering a double pin once does no harm: `load` looks versions up by key.
- **A published pin without a version** stays an unexpected error, outside the `try`. Right: it is a broken store.
- **Callers.** The only product code that writes an upgrade is `packages/server-admin/src/config/upgrade.ts`. It puts the target in the place of the pin of the same template and refuses `not_pinned`, so no product way moved a company to another template and none is lost.
- **Neutral word sentence (3.7, step 3)** against `compose.ts`: true, including the whole text, the limits 200 and 1,000, and no limit in `settings`. That neutral words are never longer than their placeholders was computed over 800 forms; the closest is one character shorter.
- **Deviation on 7.10 and 10.7** against `layers.ts` and `upgrade.ts`: true (`layer_versions`, at most 500 of each, per role and environment, no cache of its own in `upgrade.ts`).
- **Rollback is not guarded** until TIP8S07; the builder's report says so under `For other tracks:`, as the brief asks.
- No stub, no secret, no copied file (so no row in `THIRD_PARTY.md`), no industry word, nothing under `protect` changed.

## The nine existing test files, against the state before the step

Titles and `expect` lines were compared by script, the rest by reading. No title or case is gone in any of them.

| File | Cases and `expect` | Result |
| --- | --- | --- |
| `packages/config/test/layers/publish.ts` | none (helper) | only `emptyBase` is new |
| `packages/config/test/server/layers.test.ts` | 16 tests, 60 `expect` lines, as before | two `expect` read place 1 instead of 0, because the base is below; one company in each storage as before |
| `packages/server-admin/test/layers/readers.test.ts` | 5 tests, 14 | `plan.pins` names the base too; same strength |
| `packages/server/test/packs/layers.test.ts` | 1 test, 2 | same expected options; stronger, the pack is really pinned by an upgrade instead of faked in the transaction |
| `packages/server/test/permissions/support.ts` | none (helper) | optional `on`; without it as before |
| `packages/server/test/procedures/support.ts` | none (helper) | optional `on` and `crmDoc`; without `on` the same CRM pin |
| `packages/server/test/procedures/builder-data-sources.test.ts` | 6 tests, 23 | setup only; grants, feature on and feature off are all still asked |
| `packages/server/test/procedures/builder-rollback-features.test.ts` | 27 tests, 46 | setup only; storage 1 and 2 both run, and still checked with `storageOf`; upgrades between versions of the template stay |
| `packages/server/test/procedures/builder-last-known.cases.ts` | 72 `expect` lines, as before | setup only; through `builder-access-rules.test.ts` 51 tests, both storages |

**The move of a workspace to another template** was only setup in the three builder files; no `expect` was about it. Clause 7.16 now refuses it. That refusal is proved in both storages by `stored: storage 1 a pin gone` and `stored: storage 2 a pin gone` (the list with another base in the place of the first), and by the frozen case `pin issues: a pin of before that is gone, ahead of an older version`. That an upgrade keeps the company's own objects and an open draft is proved by `12 layers` in both storages and by the contract tests of `applyUpgrade`.

## Changed or new frozen files

- `docs/contracts/configuration.md`: two sentences, both true to the code. Its record line names clause 3.7 step 3 and the deviation on 7.10 and 10.7, with the reason: correct and complete.
- `packages/config/test/contract/lifecycle.test.ts`: the case of two pins became `two_bases`, a case of 41 pins `out_of_range` was added, and the `beforeAll` also publishes `nested-nav-template`. The last is more than the brief names but needed: an unpublished second base would be refused as `unknown_template_version`. Nothing is weaker; 45 tests, in both storages. Its record line names clauses 3.1 and 7.16 and the second base: correct.
- `packages/config/test/contract/layers/pins.test.ts`: new, five lines, hands `pinIssues` to the frozen suite and nothing else. Its record line says so: correct.

The hashes in `tools/contract-frozen.json` match the files and the record lines.

## For the chain session

- The first whole verify of the builder was red on `packages/server/test/procedures/portal-users.test.ts` (`hold the portal user id and never an address`, over 5 s); the log of that run confirms it was the only red test. It is outside this step (TIP8-F06-4) and may turn another whole run red.
