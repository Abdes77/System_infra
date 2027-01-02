STATUS: DONE

The measurement of visits (KWS12), built by chain F, works on the code after the merges without a repair. Every refusal of the websites now has words, found by one helper. The report of the measurement is `autobuild/reports/TWS3S16F.md`, its review `TWS3S16F.review.md`. The target of 5 s a company and tick stays **NOT MET** (p95 84.1 s, at the speed of life 23.9 s); it is recorded as TWS3-F1.

## Done when

1. **KWS12.** The whole run of 10 million was not repeated, as the brief orders. Its reading is that of TWS3S16F.md: exit 0 without `--gate`, 0 of 10,207,993 page views lost or counted twice, 1,929 s, 4 cores (Intel Xeon), 15 GB memory, PostgreSQL 16 on the same machine with `fsync` off. On today's code I ran the trial: `KWS_STEP=TWS3S16 node tools/kpi/sites.mjs --only KWS12 --small`, exit 0 in about a minute; 19,049 page views, 1,926 visits and 2,149 sums right, 8 running jobs killed, all inside their transaction.
2. **`pnpm test tools/kpi/test/sites-visits.test.ts packages/server/test/sites/visits`**: exit 0, files 12 passed, tests 318 passed. The first alone, five times, 10 passed each: 54.88 s, 54.09 s, 53.81 s, 56.18 s, **and once 94.82 s**, which is over the 60 s. That was the earliest of the five, right after `pnpm check` and with nothing else started by me; I do not know why it was slow, and it did not come again.
3. **`node tools/checks/kpi-log.mjs KWS12`**: exit 0, `kpi-log ok: row for KWS12`. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
4. **The words.** `pnpm test packages/server/test/sites/reasons.test.ts`: 6 passed. With packages/i18n, sites/visits, procedures/sites, portal/domain, the shell's navigation and access-pages-open: files 17 passed, tests 424 passed.
5. **A repair in a package**: none for the measurement. For the words, packages/i18n and apps/client changed, and packages/server has one new test.

**What the merges changed under the measurement**: nothing in fold.ts, days.ts, among.ts, keep.ts, the files of KWS12 or its tests. New beside them: visits/figures.ts (S12), and in packages/jobs account.ts (offers) and worker.ts (stray errors). By reading, neither touches how jobs are queued or claimed.

## The words

- `siteReason(error)` in `apps/client/src/views/websites/reason.ts` gives the key of a text, never a code.
- **Texts of main are used as they are**: `common:websites.rate_limited` and `look_unfinished`, `inbox:files.notConfigured`, and `shell:domain.errors.*` for the codes of a domain. So `rate_limited` has one text, which says that it can take minutes or up to an hour.
- **New**, `sites:reasons.*`: 29 texts, for the codes of Q45.317 and for pictures, names, domains, private links and the days of the figures. One is for anything wrong inside a document that is saved, one for everything unknown.
- **`reasons.test.ts` takes the codes from the source**: the types `SiteStoreErrorCode`, `SitePictureErrorCode` and `PictureError`, and every `code` and `reason` written out in the procedures `site*.ts`, in what they import of `sites/`, in domains.ts and in risk-look.ts. The types go through the real `siteAnswer`. `site_not_a_person` is left out, because it is answered as `FORBIDDEN`.
- **Broken on purpose, and put back**: eight changes. Seven turned the test red: a new code of the store, a new one of a picture, one written out in store.ts, one through `refuse`, another reason in `siteAnswer`, a changed constant, a text taken away. The eighth, a new `SitePictureErrorCode`, passed, because `siteAnswer` tells it as `site_image_gone`. The test now asks for a text of its own for each; I did not run that change again.

## Used:

`conflictReason` and `issuesOf` of `@erp/ui/problem`, `siteAnswer`, `@swc/core` as in packages/server/test/assistant/one-path.test.ts, and everything chain F built. Nothing was searched outside and no file was copied.

## Deviations:

1. `rate_limited` and `look_unfinished` have no `sites:reasons.<code>`, since main has texts for them. Texts for pictures, typed texts and days stand one level deeper (`sites:reasons.picture.bytes`).
2. More codes than Q45.317 names have words, because the brief asks for every reason the procedures can raise.
3. `siteReason` has no caller yet. It stands where the first one will be (S13); no check refused it.
4. packages/i18n/test/i18n.test.ts lists the namespaces, so it has one line more.

## Skipped:

- The whole run of KWS12, by the brief.
- **The test does not see** a code put together at run time or kept in a variable of another name. I know of none today.

## For the chain session:

- **TWS3-F1** is in `autobuild/FINDINGS.md` (low, open, for chain A).
- **sites-visits.test.ts** takes about 55 s here, close to the 60 s asked for, and took 94.82 s once. Its own limit of 240 s was never near. Nearly all of the time is the one case that runs the measurement in small twice.
- `common:websites.rate_limited` says "saved or checked very often". The same code also comes after 30 approvals or 30 withdrawals in an hour, where that is not quite the cause. I left it, as the brief says.
- `sites.get` gives `stoppedCode`, a raw code that is no refusal. Only staff have words for it (`admin:sites.stopCode`), so whoever builds *Your website* needs texts for it.
- `autobuild/state.json` was changed before this step began; I did not touch it.
