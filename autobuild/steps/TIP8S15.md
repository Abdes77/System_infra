# TIP8S15: Staff pages for kinds and several targets

## Outcome

Staff see the kind of every template, upgrade several layers of a company in one go with one change list, and see all layers of a company on its page. A module's page is for reading and says why.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808, Q48.809, "Screens" and "Browser time"
- `apps/admin/src/routes/templates/{library,detail,edit,create}.tsx`, `queries.ts`; `apps/admin/src/routes/upgrades/{page,review,change-list,rollback}.tsx`, `{queries,choices,unit-label}.ts` there; `apps/admin/src/router.tsx`; `apps/admin/src/views/tenants/overview.tsx` around 163
- `packages/api-contract-admin/src/contract.ts` (templates, upgrades, `tenants.get` as TIP8S12 and S14 left them)
- `apps/admin/test/{upgrade-choices.test.ts,page-data.test.tsx,staff-catalog.test.ts}` (how states are tested)
- `e2e/admin/{helpers.ts,upgrades.spec.ts,upgrade-review.spec.ts,templates.spec.ts}`; `playwright.config.ts`; `docs/HOWTO.md`, browser tests
- `packages/i18n/locales/{en,ar-XB}.json` (the admin's part); `packages/ui/src/index.ts` (what exists)

## Owns

`apps/admin/src/routes/{templates,upgrades}` and `views/tenants/overview.tsx`; their texts in both catalogs; `apps/admin/test/layers.test.tsx`; `e2e/admin/layers.spec.ts`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **Templates**: a filter and a badge for the kind (Base, Module, Industry); an archived one is marked. A module shows version, rank, what it requires, features, roles with whom they are for, and "Modules are changed in code"; no edit, no draft button. A pack shows its version and "The starter has changes" when so; editing is TIP13. A base has *Copy* (name and key) when the person may write templates.
- **Upgrade**: choose companies, then 1 to 10 layers with their versions; newest is proposed. One review per company: the change list grouped by layer, `requires` in words with both names, roles that would get more, layers left out and why, the merge choices as today. One target looks as before.
- **Tenant page**: all layers in the order they lie, with kind and version, the active industry marked, "newer version" where there is one. **Undo** shows the sentence of `layer_has_data`, not a code.
- Every new screen part: loading, empty, error, no right (the server's answer decides), 360 px wide, by keyboard, with names for a screen reader, `start` and `end`, tokens for colours, texts from the catalogs in English and `ar-XB`. No new page component where one of `@erp/ui` exists.
- Never on the page: raw JSON, ids as the only name, a list of 12 layers that breaks at 360 px.
- `e2e/admin/layers.spec.ts` (the spec writes `e2e/admin-layers.spec.ts`; admin files stand in `e2e/admin/`): **one flow, at most 30 s**: sign in as staff, see a module in the library, review two layers for one company, apply, see both on the tenant's page, undo; with an accessibility scan in both directions on the review. The layers are published by the test through the store with the samples and `sampleRefs`, under keys of this run. No `waitForTimeout`. Measure three runs alone: `Browser time: <s> s` in the report; slower than 30 s: make it faster, never touch the limit or another file. The gate runs it with the three neighbours in one call and reads the time from Playwright's own report.
- Pictures of the finished screens go to `docs/` or the owner's page only where the neighbours' steps put them; name them in the report under `For the chain session:`.
- Blocks first (`autobuild/RULES.md`, rule 17): staff pages are routes by the spec, and `packages/blocks-staff` holds no block yet (`src/index.ts` and `marker.ts` only); the blocks for staff screens are T19S's. So these are coded from `@erp/ui`, and the report has one line per screen `NOT FROM BLOCKS: <screen>: staff screen, no staff block exists before T19S`. If a block that does it is in the tree by then, use it.
- What the pages show comes from `templates.list` and `.get` (TIP8S14) and `tenants.get` (TIP8S12); no procedure is added here. No `URL.canParse` in browser code; a stored limit of 0 means none.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `library:` 5 (three kinds; filter; a module has no edit; copy only with the right; archived)
- `review:` 8 (two layers grouped; `requires`; widened roles; a layer left out; one target as before; eleven; an error of the server; empty)
- `tenant:` 4 (12 layers in order; the active industry; no layer; the sentence of a refused undo)
- in the browser: one test titled `staff upgrade two layers of one workspace and take it back`

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S15').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s15-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S15 verify exit $?"' > .tmp/tip8s15-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s15-verify.log | grep -q "^TIP8S15 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s15-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S15.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F15-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S15:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `apps/admin/test/layers.test.tsx` passes with the counts above, existing admin tests unchanged
- `pnpm test:e2e e2e/admin/layers.spec.ts e2e/admin/upgrades.spec.ts e2e/admin/upgrade-review.spec.ts e2e/admin/templates.spec.ts` passes, the three last unchanged, and the new test takes at most 30 s
- no text outside the catalogs, no `left`/`right`, no colour (`pnpm check`)
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Choosing an industry for a company (TIP4), the pack editor (TIP13), anything in the tenant app.
- Rollout pages (TIP8S15b).
