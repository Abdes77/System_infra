# TIP8S15b: Rollout pages

## Outcome

Staff make a rollout of one or several layers, watch it company by company, and can always end or go on with it. There is no such page today.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808, "Screens"
- `packages/api-contract-admin/src/contract.ts`, the part `rollouts` as TIP8S13 left it; `packages/server-admin/src/fleet/rollouts/control.ts` 100 to 190 (what each action asks of the state)
- `apps/admin/src/routes/upgrades/{page,rollback}.tsx` and the choice of layers TIP8S15 made there; `apps/admin/src/router.tsx`; `apps/admin/test/layers.test.tsx` (how states are tested)
- `packages/i18n/locales/{en,ar-XB}.json` (the admin's part); `packages/ui/src/index.ts`; `autobuild/UI_DEFERRED.md` line 85 (what T11ES05 wanted)

## Owns

New `apps/admin/src/routes/rollouts/` with its routes in `router.tsx` and its menu line; its texts in both catalogs; `apps/admin/test/rollouts.test.tsx`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Three pages: the list (newest first, state, layers, counts), *New* with the choice of layers of TIP8S15, and one rollout: its layers with kind and version, its state with the reason of a pause, waves with counts, per company from and to and what went wrong.
- **All five actions**: `start` (`ready`), `pause` (`running`), `resume` (`paused`; after a pause by the gate the page says that it goes on to the next wave), `cancel` (any open state, asked once more), `rollback` (never while `running`; companies that were refused are listed with the sentence of `layer_has_data`). Without `resume` and `cancel` a paused rollout stands for ever and refuses every new one that shares a layer (`rollout_open`). The page offers what the state allows; the server's answer decides.
- While `severalLayers` is false (TIP8S13), *New* takes one layer and says why in words: several can be rolled out together once the new version of the app runs everywhere. It is not a button that is always refused.
- The smallest version of T11ES05: a selector for companies, wave sizes and the filters of a preview stay with part 59; name them in the report.
- Every page: loading, empty, error, no right (the server's answer decides), 360 px wide, by keyboard, with names for a screen reader, `start` and `end`, tokens for colours, texts from the catalogs in English and `ar-XB`. New routes load late, as the others in `router.tsx`; no `URL.canParse`; a stored limit of 0 means none. No raw JSON, no id as the only name.
- Blocks first (`autobuild/RULES.md`, rule 17): `packages/blocks-staff` holds no block yet, staff screens are T19S's; so these are coded from `@erp/ui`, and the report has one line per screen `NOT FROM BLOCKS: <screen>: staff screen, no staff block exists before T19S`. If a block that does it is in the tree by then, use it.
- No browser test of their own: the budget of the track is used by `e2e/admin/layers.spec.ts`. So the component tests cover every state and action.

- Since main 07ecfa14fa `rollback.tsx` and `review.tsx` show notices and refused workflows (`upgrade-notices.tsx`, `workflow-refusal.ts`, props `canEdit`): keep them, also for several layers; the sentence of `layer_has_data` stands as the text of the failed notice.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `rollout:` 12 (the list; empty; an error of the server; no right; *New* with two layers; *New* while several are off; the page of one with 12 layers; start; pause, then resume; resume after a pause by the gate; cancel; a refused rollback shows the sentence)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S15b').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s15b-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S15b verify exit $?"' > .tmp/tip8s15b-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s15b-verify.log | grep -q "^TIP8S15b verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s15b-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S15b.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F15b-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S15b:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `apps/admin/test/rollouts.test.tsx` passes with the count above, existing admin tests unchanged
- no text outside the catalogs, no `left`/`right`, no colour (`pnpm check`)
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Waves by hand, preview filters and change sets (part 59, T11ES05); alerts.
