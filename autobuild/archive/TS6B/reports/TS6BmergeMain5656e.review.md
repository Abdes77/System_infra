# TS6B: independent review of the merge of main 5656e4d24a and of the changed checks

Reviewed: merge a5a38465ad and the commits 6cb1874284, 9483e0fa0c, a03cbd26ac, 630a5334c2. Nothing was changed but this file.

**Verdict.** The merge is right: no MUST and no SHOULD against its code, one SHOULD for a missing test. The checks need one repair (M1) before TS6BS15 starts, because that step has no review and its gate is all that looks at the list of suites. `fullrun` refuses every wrong, cancelled, skipped or foreign run I tried and fails when GitHub cannot be asked; it has one gap (S1).

## MUST

**M1. A changed list of suites goes unseen.** autobuild/steps/ts6b-checks.mjs:807-809 (`codeChangedAt` leaves out tools/accept/suites.json) and 924-975 (`suites`).
In place of the age, `suites` compares a reading's command with *today's* list only. Nothing compares today's list with the one the step began with. Tried in a scratch clone with good records, the list committed after the readings; each ends with exit 0:

- `minPassed` of `test:e2e` lowered from 260 to 1. `run.mjs --floor` reads the same lowered number.
- The command of `regions-guard` replaced by `true` in the list, and "run" with it.
- The limit of `test:a11y` raised from 566 to 616 s.
- The suite `test:pwa` taken out of the list.

A changed list not yet committed was not seen before either. New is that the commit after the readings no longer makes them old, and that commit is now the normal way. The brief itself expects `test:a11y` to be stopped by its limit, so a raised limit is the likely false pass; the file is not under `protect`, and `fullrun` cannot help, since GitHub runs on the changed list.

Smallest repair, tried: in `suites`, compare with the list at `baseOf('TS6BS15')`. Every suite of it is still there and the same in all but `timeout`; `timeout` is not higher, except for `registry` and `regions-guard`. With it all four are refused and the 40 planted cases still end as expected. The clone of ts6b-suites-cases.mjs then needs a ref `origin/main`, which `baseOf` reads. Add the four as planted cases.

## SHOULD

**S1. GitHub's run tests the head joined with main, not the head.** ts6b-checks.mjs:748-785.
For a `pull_request` event the checkout is `refs/pull/303/merge`. The log of the accepted run 52706154893 says "Merge 80b4efde52… into b7b7de539b…". There main was already in the head, so the tree was the same. If main has moved when the run starts, the run is green on code this branch does not hold, and `fullrun` still prints "passed on this code". A fault here that main has repaired since would be hidden. The orchestrator's notes tell him to look at main first; no check does. With a run whose start was set to after 5656e4d24a landed, while its head lacks that commit, the check ends with 0.
Repair: `git fetch origin main`, take main's first-parent commit at `run.created_at` (`git rev-list -1 --first-parent --before=<created_at> origin/main`) and refuse when it is no ancestor of `head_sha`. The commit named in the log of `static` is the exact form.

**S2. A merge that brings only documents brings main's readings as this track's.** ts6b-checks.mjs:807-809.
Main records its own runs in docs/acceptance/suites.json. If a merge brings no code and main's entries are later than this branch's last change of code, they pass as readings of this tree. Tried: exit 0; the old rule refused it, because the merge commit was newer.
Repair, tried together with M1: take the later of the two times, that of the last code change and that of the last first-parent merge (`git log -1 --first-parent --merges --format=%ct`).

**S3. `docs/` as a whole counts as no code, in both checks.** ts6b-checks.mjs:782-783 and 808.
Tests and checks read these files: docs/contracts/tenancy.md, SETTINGS.md, HOWTO.md, RUNBOOK.md, ARCHITECTURE.md, HUMAN_TODO.md. Tried: docs/contracts/tenancy.md overwritten and committed after the run, `fullrun` ends with 0. In TS6BS15 the gate's `frozen` and `static` catch the contracts and `pnpm check`. The tests that read documents are caught only by GitHub's run at the closing, after TS6BS16 has written in several of these files.
Repair: do not leave out `docs/contracts/` in either check. Say in TS6BS16's part of the notes that its documents are proven only by the closing run.

**S4. `suites` does not see code that is changed and not committed.** ts6b-checks.mjs:808. Tried: exit 0. This is no loosening, the old rule had the same hole. With GitHub's run `fullrun` refuses such a tree. With the local record only `protect` stands there, and it does not name `tools/build`, `tools/dev`, `tools/e2e`, `.github` or `pnpm-lock.yaml`.
Repair: refuse in `suites` when `git status --porcelain` lists a file outside the three exceptions.

**S5. No test asks a public link of another region's workspace.** packages/server/test/isolation/regions.test.ts:819 sends every portal procedure, `portal.linkOpen` too, with no header and with a session cookie, never with `x-portal-link`. By reading it is safe (below).
Repair: a third entry `{ 'x-portal-link': <token of an active link> }` in that list, and one 200 in its own region.

## What was right

**The merge**
- Of the files only one side changed, none differs from that side. In the 14 of the 16 files changed on both sides that I compared line by line, every line main added is there; of this track's only the six that 6cb1874284 reworded are gone. tools/accept/suites.json differs from main's by six lower limits and nothing else. autobuild/archive is main's.
- The joined case in `export-delete.test.ts` is main's split by region with this track's stricter count of operations of either kind, asked again after the refused export. Nothing of either side is lost.
- The four document lines stand as main has them, with this track's words beside them.

**Main's new server code**
- `portalHostStage` refuses an unknown host, a closed tenant and one of another region (`refusedHere`) before the gate, the charge and `rpc.ts`. A link is read only after that, in `getTenantDb(host tenant)`, by tenant id and hash. The token names no tenant, so one of another tenant is the same 404. The cookie is not read for a link request.
- `portal-links.ts`, `link.ts`, `left-roles.ts`, `sso/membership.ts` and `portal-link.ts` of the configuration reach tenant rows only through `getTenantDb` or the caller's tenant transaction, each statement with `tenant_id`. Writes go through `commitChange` or `setUserRoles`.
- No new list of databases, sweep, scheduled part, use of the queue's login or `dispatch` credential.
- `portal_links` is protected and is in `TENANT_TABLES`, the client role's list, the export columns (its hash left out), the isolation inputs and the assistant's rules (`create` and `revoke`: `never`).
- Frozen file changed, by main only: docs/contracts/permissions.md (§5.9). Its hash is in tools/contract-frozen.json, and `ts6b-checks.mjs frozen` ends with 0.

**The checks**
- The gate of TS6BS15 only gained commands (`e2e-gate --reviewed`, `frozen`), and `suites` now asks for `test:a11y`. The gate of TS6BS16 is the same, and `docs` asks for more. `kpi:billing` at 255.8 s is in docs/KPI_LOG.md.
- A change of the KPI scripts, a test, `e2e/`, `package.json` or `tools/accept/run.mjs` that is committed makes the readings old, by a merge with older commits too.
- `fullrun`: 42 of 42 planted cases as expected; `suites`: 40 of 40 on `HEAD`. A rerun of failed jobs counts as green, as at GitHub; order 1031 does not forbid it.

## Ran

`ts6b-fullrun-cases.mjs`; `ts6b-suites-cases.mjs HEAD`; my own cases in scratch clones; `ts6b-checks.mjs frozen` and `suites` (red as expected before the step); `run.mjs --floor` (red for `test:e2e` and `test:a11y`, as the brief says). Tests: isolation/regions, server/test/regions, portal/links, portal/link-attacks, export-delete, the table of the links, db/test/registry, tools/accept: 31 files, 487 tests, all passed.

Not read: the settings screens of the inbox, the chat's packages, `posts-wire-meta` and `tools/posts/live-meta.mjs` beyond a search for connections and credentials; most of `packages/config/src/link-config.ts` and `server/portal-link.ts`. Not run: full `pnpm verify`, browser suites, KPIs, split mode.
