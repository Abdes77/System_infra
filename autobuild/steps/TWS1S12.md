# TWS1S12 · Independent review as an attacker, and hardening

## Outcome

Somebody who built none of it has tried to see, change or put online what is not theirs, and each hole found is closed at its cause with a case that failed before. The line owed to the stronger model is written.

**Corrected on 25 December 2026, after the merge of main 9d38f8b310 and TWS18 ef5a4e4d43; this wins over what stands below:** TWS18's review S14 is done (S14b holds its repairs); only its acceptance TWS18S16c was open. Tenant migrations 3811 to 3814 were not in main 9d38f8b310: look again. New to try: the public picture address after TWS1S08c (finding TWS1-F1), and finding TWS1-F2: private links of a website go on working after a restore of the tenant, while `packages/db/src/tenant-tables.ts` and DECISIONS say they are gone: make the links end with the restore, or the text true, with a test.

**Corrected on 30 December 2026, after the merge of main 4117a99956 (autobuild/reports/TWS1-merge-4.md); this wins over everything else here:** Also read: platform migration 4502, and S08c and S08d. Also attack: a site of another region's tenant; `provision_tenant` with region and website name at once; a closed company with the setting `keep`; the payments' address question. A private link has no limit of requests: judge it, and repair it when it is small. TWS1-F2 is still open. Tenant migrations 3811 to 3814 were not in main 4117a99956: look again (`git ls-tree origin/main packages/db/migrations/tenant/`). A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). A reviewer never runs a full verify (order 1007). A style address reads the database on every request (so before S08c too): judge it with the private link's missing limit. Read as an independent eye the repair of S08d's review: `SiteGate.live(hostname, within?)` in packages/server/src/sites/serve.ts and its use in tenant-payments/seams.ts and prepare.ts (the site read inside the caller's open transaction, nothing kept, another tenant's site unknown); the review asks for it before `payments.tenant` is switched on. Also attack: a customer who looks for the staff's setting through `settings.module.list`; the website of a workspace that was closed and is opened again.

## Needs from TWS7 and TWS18

Nothing new. The reviews of the parts these tracks own are theirs: TWS7S11 (`@erp/site`, done) and TWS18S14 (the door, open when this was written). A hole you find in their files is reported under `For the chain session:` with a way to repeat it, not repaired here.

## Read

- autobuild/SPEC.md, "Independent review", "Frozen clauses changed", Q45.103, Q45.115, Q45.116; docs/design/part-45.md section 13
- packages/db/migrations/platform/4500, 4501, packages/db/migrations/tenant/4502 to 4509; packages/server/src/sites/** without door/; packages/server/src/procedures/sites.ts, site-domains.ts; the third surface in packages/server/src/sites/domains.ts, custom-domains.ts and adapters/hosting.ts; packages/db/src/db-limits.ts; apps/site/server/**
- the findings of autobuild/reports/TWS1S*.review.md; what S11a and S11b measured, if they are done (this step does not wait for a speed target); the head and the last lines of autobuild/FABLE_OWED.md

## Owns

- repairs in the files S01 to S11b own; packages/server/test/sites/attacks.test.ts, packages/db/test/sites-attacks.test.ts (new)
- **autobuild/FABLE_OWED.md: one new row at its end** (this brief names the file, so rule 11 allows it); docs/THREAT_MODEL.md; docs/DECISIONS.md (end)
- packages/db/migrations/platform/4509_* or tenant/4509_* for a repair that needs one, additive

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## What to attack

You did not build this. Answer each question **by trying, with a case**, not by reading alone; keep the cases that hold.

1. **Host to tenant.** Any `Host`, `X-Forwarded-Host`, port, dot, letter case, international spelling, two values, a preview name, a name just let go and taken by another: can a request reach a tenant its host does not name?
2. **A name on two surfaces**, by order, by timing, by all four functions that write names, by `activate` after the other surface took it, by the job.
3. **The triggers behind the yes**: insert, update, `on conflict`, two at once, a savepoint, a time in the future, each as `erp_client` **and** as `erp_admin`; a definer function that runs as the owner. **`tenant_fn.restore_swap` again:** the review of S02 put a site online as `erp_admin` with a yes nobody gave (autobuild/reports/TWS1S02.review.md, finding 1). Look for tenant migrations 3811 to 3814 (`ls packages/db/migrations/tenant/381*`), track TS10B's repair. All four there: try the same way again, keep the case, and say whether it is closed. Not all there: the hole is open; record it so in the report and docs/THREAT_MODEL.md, with the sentence that `sites.core` stays off until they are in `main` together, write no case that is red or skipped, and no new version of the function (4509 would undo theirs).
4. **Who may say yes**: support staff, an API key, a job, the assistant, a viewer, a person removed a second ago, a person of another tenant with the same address, two tabs with an old `rev`.
5. **The preview token**: guessed, altered, of another host, expired, of a version flagged since; does it end up in a log, a `Referer`, an audit row, the network's cache?
6. **What a kept answer depends on**: headers, cookies, query, `HEAD`, a language, mode, a part switched off, two tenants alike; poisoning by an error or by a 404 of another site.
7. **What the marks `lockExempt` open** to a tenant that is shut, and `sites.` keys that stay in `restricted`.
8. **The app's own list**: every route with every "off"; the list of loaders and routes a stranger can reach; every key the app may hold; `isOwnSite` and `isActiveSiteAddress` with odd names.
9. **Personal data** in audit rows, events, logs and errors, searched for with a marked value sent in everywhere a stranger can send one.

A repair changes the cause and stays small. A finding you leave open is a line in the report with its harm and the reason. Is tenant isolation, sign-in or permission changed by a repair, the review of this step reads it a second time.

## The row for autobuild/FABLE_OWED.md

One row in the form of the others: track TWS1, step TWS1S12, "independent review of the website server: tenant isolation (host to tenant, a name on one surface, the triggers behind the yes, kept answers) and permissions (who may say yes, the preview token, `lockExempt`), done on Opus at high; Fable owed by COORDINATION section 13 point 1", and where: `git log --oneline --grep '^TWS1S'`, `autobuild/archive/TWS1/`.

## Done when

- `pnpm test packages/server/test/sites/attacks.test.ts packages/db/test/sites-attacks.test.ts` passes, with at least one case for each of the nine questions.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/db/test/sites-yes.test.ts packages/db/test/site-domains.test.ts` passes.
- `pnpm kpi:k2 --gate` exits 0; only when a repair touched serving, the store or a trigger, `KWS_STEP=TWS1S12 node tools/kpi/sites.mjs --only KWS4,KWS6 --gate` exits 0 too, and the report says which it was; `pnpm kpi:k1 --gate` is run, and if it ends only because its 240 s are over, and not on a leak, that is noted and the work goes on (it is repaired elsewhere).
- `grep -c '| TWS1 | TWS1S12 |' autobuild/FABLE_OWED.md` says 1 and no other row changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Verify: exit 0`, a table: question, tried, found, repaired where, and a line `restore_swap:` closed or open.

## For the reviewer

You did not see the work and try to break it. You are the second pair of eyes on isolation and permissions. Take the questions 1, 3, 4 and 6 again without reading the builder's table first; then compare. **List every changed frozen file by its full path** if a repair touched one. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S12.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S12.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S12.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, billing/ended-debt.test.ts "goes the whole way", request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S12: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

New behaviour, speed, files of TWS7 and TWS18, a review on another model.
