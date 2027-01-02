Changed outside autobuild/ and docs/: by this review apps/client/src/views/websites/reason.ts and packages/server/test/sites/reasons.test.ts; by the step those two and packages/i18n (init.ts, both catalogs, its test); by the repair 03e9664f24 tools/kpi/sites/kws12.mjs, kws12-run.ts, tools/kpi/test/sites-visits.test.ts, packages/i18n (both catalogs) and packages/server/test/sites/look-job.test.ts. No frozen contract file and no path the builder was barred from was changed.

# TWS3S16 · Independent review

One fault found in the words, and repaired. The measurement and the repair after GitHub's run hold. `github-green.sh` fails safe in the cases tried, with three limits named below; it was not changed.

## Findings

### Medium

1. **A picture refused because the company's storage is full got the general text. Repaired.** `siteImages.add` itself asks `checkQuota` and answers `QUOTA_EXCEEDED`, which is neither a `CONFLICT` nor a `VALIDATION`, so `siteReason` said "Load the page again ... try once more". That cannot help, and it stood beside the shell's own right message. `siteReason` now gives main's text, `limits:quota.storage.bytes`. The new case in `reasons.test.ts` takes the limits from the `checkQuota` calls in the procedures, so a new one without a text turns it red. One line in docs/DECISIONS.md.

### Low, open

2. **A read-only workspace, a request limit (`RATE_LIMITED`, `TENANT_BUSY`) and a missing right** still give the general text. They are refused before the procedures run. The shell shows its own message for the first two, not for the missing right. The screen of S13 should show `billing:readOnly.refused` for `TENANT_READ_ONLY`, as the other settings pages do.
3. **`reasons.test.ts` reads the procedures and the files of `sites/` they import directly**, not what those import in turn. By search, every `ValidationError` raised in `sites/` today stands in a file it reads (store.ts, preview.ts, risk-look.ts).

## `github-green.sh`: can it say green for code that was not tested whole?

Not for a run with a failed, skipped or cancelled part: `verify` and `e2e` in ci.yml always run and are red then. No answer from GitHub, or a closing commit that is not in the state asked for, is exit 1. Run now, it says "no green run yet" (the run on 03e9664f24 is in progress), which is right. Three limits, by reading:

- **GitHub tests the merge of the commit with main, not the commit alone.** The two are the same only while main is contained in the branch. That holds now (main 95b113c9f6 is merged). If main moves before a run starts, a green speaks for the branch together with the newer main. A check that the run's base is an ancestor of the commit would close this.
- **With the new rule of a later commit**, a green speaks for that later commit. The older state itself may have been red (def435a4c0 was). Order 1214 allows this, but the line `GREEN: ... was built on <P>` does not say it; it should name the commit that was tested.
- **Differences inside `autobuild/` are not compared**, so they count as tested although they may not be.

It lies under autobuild/, where a reviewer may not edit: for the chain session.

## The repair 03e9664f24

- **Free disk:** only a folder that is not there (ENOENT) counts as not known, and the run says so; every other error and too little space still stop it. Right.
- **The event put forward:** only in the small trial (`hurried`). It changes when a pointer is due and nothing that is counted. An event handed on twice is already expected by the dispatcher, which counts duplicates. The whole run is untouched.
- **`rate_limited`:** true for saves, looks, private links, approvals and withdrawals, and for a wait of a minute and of an hour. Each is refused before anything of it is kept.

## What was run, on the final code

- `pnpm test tools/kpi/test/sites-visits.test.ts packages/server/test/sites/visits`: 12 files, 319 tests passed, 88 s for both together. I did not time the first alone; the 60 s rest on the reports.
- `reasons.test.ts`, `look-job.test.ts`, packages/i18n and `procedures/sites.test.ts`: 4 files, 81 tests passed.
- `KWS_STEP=TWS3S16 node tools/kpi/sites.mjs --only KWS12 --small`: exit 0, 56 s; 19,049 page views right, 8 running jobs killed, 7 inside their transaction.
- The same with `--plant twice` (without `--gate`): exit 1, naming one visit, one sum and one company.
- `node tools/checks/kpi-log.mjs KWS12`: exit 0. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Broken on purpose and put back: a new `SitePictureErrorCode` (the change the builder had not run again) and a new `SiteStoreErrorCode`. Each turned `reasons.test.ts` red.

**A mistake of mine:** I first started the planted run without `--small`, so the whole measurement ran for about 18 minutes, against the brief. I stopped it with an ordinary signal. Its processes and its database are gone, and docs/KPI_LOG.md and autobuild/kpi.json are unchanged. It gave no reading. My typecheck ran beside it, hence its 624 s.

## Only read, or not done

- Read: the numbers of TWS3-F1 against TWS3S16F.md (they agree), and chain F's report and review.
- Not done: the count of a sample by hand (chain F's reviewer counted the 1,068 page views of one company), the whole run of 10 million, and `pnpm verify`, as the brief orders.
