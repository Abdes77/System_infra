# TIP8S06b: Several pins in the stores

## Outcome

Both stores take up to 40 pins in the order of design D1 and refuse every other list by name. The rollback that refuses is a step of its own, TIP8S07; until it is done, a rollback of a module is **not guarded**. The branch does not reach `main` before the closing, so that gap never ships: say it in the report under `For other tracks:`.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## What is there already

This step takes the place of TIP8S06, which was built and whose own tests passed, but whose brief forbade a change that the frozen clause 7.16 asks for: six existing test files pinned a module without a base, or took a pinned template out by an upgrade. The whole work, with the correction of those tests, stands in `autobuild/steps/TIP8S06b.work.patch`; the report of TIP8S06 is `autobuild/reports/TIP8S06.md`. **Begin with `git apply autobuild/steps/TIP8S06b.work.patch`, read every hunk against this brief as your own work, and correct what is wrong.** Its line in `docs/DECISIONS.md` on the six files still says they may not be changed: rewrite it to what is done. Apart from that, what is missing is the wider run of tests and the whole verify.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.805
- `docs/contracts/configuration.md` 3.1, 7.5, 7.16; `packages/config/test/contract/layers/pins-cases.ts` (`PinIssues`)
- `docs/design/part-48.md` lines 17 to 40 (D1), 328 (stores)
- `packages/config/src/server/tenant-store.ts` 644 to 929 (`commitVersion` 824); `object-store.ts` 675 to 757 (`commitVersion`); `store.ts` (the dispatcher); `layers.ts` (TIP8S05)
- `packages/config/test/contract/lifecycle.test.ts` 240 to 275 (the case of two pins) and `helpers.ts`

## Owns

`PINS_MAX` in `contract.ts`; new `packages/config/src/pins.ts` (`pinIssues`); `commitVersion` in both stores; `packages/config/test/contract/{lifecycle.test.ts,layers/pins.test.ts}` with record lines; `packages/config/test/layers/stores.test.ts`. Also `docs/contracts/configuration.md` (the two sentences below), and, **for their setup only**, these nine files: `packages/config/test/layers/publish.ts`, `packages/config/test/server/layers.test.ts`, `packages/server-admin/test/layers/readers.test.ts`, `packages/server/test/packs/layers.test.ts`, `packages/server/test/permissions/support.ts`, and in `packages/server/test/procedures/` `support.ts`, `builder-data-sources.test.ts`, `builder-rollback-features.test.ts` and `builder-last-known.cases.ts`. A module gets a base under it; a test that needs a template of its own starts its workspace on it. **No case, no `expect` and no title goes or gets weaker**; an expected value changes only where the base now stands in the list (a pin more, the module at the second place). The report lists each changed `expect` with its reason, and that both storages are still covered.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests (but the nine files above) and checks; nothing in `templates/crm`.

## Interfaces and rules

- `PINS_MAX` 40. `commitVersion` refuses in the order of clause 7.16, all at `pins`, by `pinIssues(refs, before)`, which passes the frozen suite. A provision may have several pins. No existing company has more than one, so no data changes.
- The frozen case "two pins refused `out_of_range`" becomes "two bases refused `two_bases`", plus 41 pins `out_of_range`. Nothing else in `lifecycle.test.ts` changes. Record line with clause 3.1, 7.16 and the reason.
- One sentence in clause 3.7, step 3, of `docs/contracts/configuration.md` (TIP8-F04-1), as `packages/config/src/compose.ts` does it and its tests hold: when a text gets longer than its place allows with a pack's word, it takes the neutral word instead, so a composed document always opens. Read the code first and write exactly what it does.
- In the same file, the deviation "§7.10, §10.7: the template-layer cache is kept per package" (TIP8-F05-2) is no longer true since TIP8S05: correct it after `packages/config/src/server/layers.ts` (one memory, in `@erp/config/server`, read through `layer_versions`). Both sentences go under one record line.
- `rawLayersOf` and `layerRefsOf` are ready in `layers.ts` (TIP8-F05-3); only the second is exported from `@erp/config/server`. `commitVersion` of both stores asks `layersToPin`, which turns a missing version into `unknown_template_version`. `layer_versions` answers a pin asked for twice only once: never match by index.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- every title of the frozen `pin issues:` cases, through `layers/pins.test.ts` (7)
- `stored: storage 1 <case>` and `stored: storage 2 <case>`, 8 each: 12 layers; 41; two bases; wrong order; unknown version; a pin gone; an older version; provision with three

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S06b').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s06b-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S06b verify exit $?"' > .tmp/tip8s06b-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s06b-verify.log | grep -q "^TIP8S06b verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s06b-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S06b.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F06-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S06b:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- the new test files and the changed `lifecycle.test.ts` pass with the counts above
- `pnpm verify` exits 0, run by you as above, and the report says so
- the six test files that were red pass, with as many tests as on `HEAD` before this step (the report gives both numbers per file)
- `node tools/checks/frozen.mjs` passes; all other tests of `packages/config` and `packages/server-admin/test/{upgrades,contract}` pass, unchanged but for the nine files under "Owns"

## Out of scope

- `leavingLayersWithData` and the refusal of a rollback (TIP8S07); the matrix of all ways (TIP8S11); `activate` in a plan (TIP8S08); giving roles (TIP8S09).
