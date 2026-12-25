# TIP8S15: Staff pages for kinds and several targets

## Outcome

Staff see the kind of every template, upgrade several layers of a company in one go with one change list, roll several out together, and see all layers of a company on its page. A module's page is for reading and says why.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808, Q48.809, "Screens" and "Browser time"
- `apps/admin/src/routes/templates/{library,detail,edit,create}.tsx`, `queries.ts`; `routes/upgrades/{page,review,change-list,queries,rollback}.tsx`; the rollout pages in `routes/operations/`; `apps/admin/src/views/tenants/overview.tsx` around 133
- `packages/api-contract-admin/src/contract.ts` (templates, upgrades, rollouts as TIP8S12 to S14 left them)
- `apps/admin/test/{upgrade-choices.test.ts,page-data.test.tsx,staff-catalog.test.ts}` (how states are tested)
- `e2e/admin/{helpers.ts,upgrades.spec.ts,upgrade-review.spec.ts,templates.spec.ts}`; `playwright.config.ts`; `docs/HOWTO.md`, browser tests
- `packages/i18n/locales/{en,ar-XB}.json` (the admin's part); `packages/ui/src/index.ts` (what exists)

## Owns

`apps/admin/src/routes/{templates,upgrades}`, the rollout form and `views/tenants/overview.tsx`; their texts in both catalogs; `apps/admin/test/layers.test.tsx`; `e2e/admin/layers.spec.ts`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **Templates**: a filter and a badge for the kind (Base, Module, Industry); an archived one is marked. A module shows version, rank, what it requires, features, roles with whom they are for, and "Modules are changed in code"; no edit, no draft button. A pack shows its version and "The starter has changes" when so; editing is TIP13. A base has *Copy* (name and key) when the person may write templates.
- **Upgrade**: choose companies, then 1 to 10 layers with their versions; newest is proposed. One review per company: the change list grouped by layer, `requires` in words with both names, roles that would get more, layers left out and why, the merge choices as today. One target looks as before.
- **Rollout**: the same choice of layers; the page of a rollout lists them; per company from and to.
- **Tenant page**: all layers in the order they lie, with kind and version, the active industry marked, "newer version" where there is one. **Undo** shows the sentence of `layer_has_data`, not a code.
- Every new screen part: loading, empty, error, no right (the server's answer decides), 360 px wide, by keyboard, with names for a screen reader, `start` and `end`, tokens for colours, texts from the catalogs in English and `ar-XB`. No new page component where one of `@erp/ui` exists.
- Never on the page: raw JSON, ids as the only name, a list of 12 layers that breaks at 360 px.
- `e2e/admin/layers.spec.ts` (the spec writes `e2e/admin-layers.spec.ts`; admin files stand in `e2e/admin/`): **one flow, at most 30 s**: sign in as staff, see a module in the library, review two layers for one company, apply, see both on the tenant's page, undo; with an accessibility scan in both directions on the review. The layers are published by the test through the store with the samples, under keys of this run. No `waitForTimeout`. Measure three runs alone: `Browser time: <s> s` in the report; slower than 30 s: make it faster, never touch the limit or another file.
- Pictures of the finished screens go to `docs/` or the owner's page only where the neighbours' steps put them; name them in the report under `For the chain session:`.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `library:` 5 (three kinds; filter; a module has no edit; copy only with the right; archived)
- `review:` 8 (two layers grouped; `requires`; widened roles; a layer left out; one target as before; eleven; an error of the server; empty)
- `rollout:` 3; `tenant:` 4 (12 layers in order; the active industry; no layer; the sentence of a refused undo)
- in the browser: one test titled `staff upgrade two layers of one workspace and take it back`

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S15').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s15-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S15 verify exit $?"' > .tmp/tip8s15-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s15-verify.log | grep -q "^TIP8S15 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S15.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F15-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S15:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `apps/admin/test/layers.test.tsx` passes with the counts above, existing admin tests unchanged
- `pnpm test:e2e e2e/admin/layers.spec.ts` passes, the report has `Browser time:` with at most 30 s
- `pnpm test:e2e e2e/admin/upgrades.spec.ts e2e/admin/upgrade-review.spec.ts e2e/admin/templates.spec.ts` passes unchanged
- no text outside the catalogs, no `left`/`right`, no colour (`pnpm check`)
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Choosing an industry for a company (TIP4), the pack editor (TIP13), anything in the tenant app.
