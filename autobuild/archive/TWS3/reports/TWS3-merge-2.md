STATUS: DONE

Second merge of `origin/main`, at `1b59ba7fd4`, into `claude/final-build-tws3` (our side `46336be883`, base `13f5841fd8`). Everything is resolved and staged; nothing was committed.

## Conflicts

| File | Main wanted | We wanted | Now |
| --- | --- | --- | --- |
| `apps/site/server/routes/index.ts` | `REPORT_ROUTES` | `consent`, `visit` | all, in the order of the path: base routes, `/_s/c` and `/_s/where`, `/_s/report`, `/_s/v` |
| `autobuild/FABLE_OWED.md` | its rows; the row TWS1S12 is closed there | our row TWS3S17 | main's rows and our one row; TWS1S12 stays closed |
| `autobuild/kpi.json` | TOF2-KOF3, KWS23 | KWS11 | both; KWS1, KWS2, KWS9 and KWS11 are ours (main has not changed them since the base), everything else is main's |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | its lines | ours | both, main's first; compared by script, no line of either is missing |
| `packages/config/src/feature-keys.ts`, `features.ts`, `packages/api-contract/test/contract.test.ts` | `billing.offers` | `sites.tracking` | both, `sites.tracking` beside the other keys of websites |
| `packages/server/src/automations/exceptions.json`, `packages/server/src/jobs/index.ts` | the jobs of states, look and telling | the jobs of visits | both |
| `packages/server/src/sites/door/rules.ts` | rule `report` | `consent`, `consent-back`, `unasked` | all four, in the order of the name |
| `packages/server/src/sites/pages.ts` | the link "Report this site" in the footer | `shownDoc` | both |
| `packages/server/src/sites/register.ts` | the real look, or the stand-in | the seams of visitor, consent and steps | both |
| `packages/site/src/index.ts`, `packages/site/locales/{ar,en,sv}.json` | `siteText`, `report.*` | the consent exports, `legal.visits.*`, `visits.*` | both, the texts in the order of the key |
| `packages/jobs/test/sleep.test.ts` | 6 schedules that may wait | 7 | counted anew: 5 in the base, 1 of main, 2 of ours: 8 |
| `packages/server/test/background/schedules-may-wait.test.ts`, `packages/server/test/isolation-jobs/sites.ts` | its jobs | ours | both |
| `packages/server/test/sites/door/drivers.ts` | the driver of `report` | the three of consent | all |
| `packages/server/test/sites/register.test.ts` | the key `look` | `consent:steps`, `visitor` | one list of the five keys |
| `e2e/db.ts`, `e2e/sites.spec.ts` | websites of staff, the report page | `visitRows`, `watchSite` | both |
| `tools/contract-frozen.json` | its hashes | ours | written by `pnpm contract:record` |

41 files outside `autobuild/` were changed by both sides. In 24 of them our change against main is line for line our change against the base. The other 17 are the conflicts above and lines both sides had added alike; those were looked at.

## Places without a conflict that had to change

- `packages/db/src/person-tables.ts` (new in main, T12I): every tenant table needs a line on what an erasure does with it. Our six have theirs: `site_visitors`, `site_beacons`, `site_visits`, `site_steps` are `module:sites`, `site_consents` is `ids`, `site_days` is `none`.
- `packages/server/src/sites/consent/page.ts`: `/_s/c` has the link "Report this site" in its footer, like every other page of a website now.
- `packages/server/src/sites/consent/routes.ts`: a refusal of the door carries `x-door` also on the page for a browser without script. Main's `measured` counts refused robots by that header, and `/_s/report` sets it on its pages too. The assertion in `routes.test.ts` that expected no header there expects the code now.
- `packages/server/test/sites/app.test.ts`: main gives no private link without a look, so the file sets the stand-in, as `headers.test.ts` does.
- `packages/server/test/sites/consent/routes.test.ts`: the list of all routes has `/_s/report`. New case: a website whose live version is held for staff is seen, and there a page view, a yes and a withdrawal work; once staff stopped it, `/_s/c`, `/_s/where` and `/_s/v` are the plain 404 and no row changes.
- `docs/DECISIONS.md`: the merge line for `docs/contracts/tenancy.md` (`802bc451...`), and three lines on the choices above. **One older line of ours was changed in place:** the merge line of merge 1 (`7c5e0b14...`) named a hash that main's own merge line also names, which the check refuses. It is a change line now, with clause §5.1 and the review `TWS3merge1.review.md`, which read that text. TWS12 and TOF1 did the same with theirs.

Looked at and left as it is: `host.ts` (that a name is none is kept 5 s; `resolveSiteHost` for a referrer), `serve.ts` (one reading for all who ask at once), `store.ts` and `preview.ts` (our code calls none of what changed), `routes.ts`, `health.ts`, the fold's look at versions, `mayBeShown` for the place of a yes.

## The migration

None new. Main holds neither 3817 nor 4588, and no body of `tenant_fn.rule_of_restore` newer than 3816, so 3818 stands unchanged.

## The repair: "a network that floods with solved sums"

The time went into the sums, about 0.3 s for each round. The sendings before the last rounds are now counted by the door's own code (`doorCounters`, `roomForVisitor`) without solving, and the two floods up to the mark are made in a `beforeAll`. The four sendings that bring the mark, the four after it and the strangers still solve real sums.

- Time alone: 0.64, 0.73 and 0.82 s in the last run of the three by themselves; the old version took 2.4, 3.2 and 1.2 s beside it. No limit was raised, nothing is skipped.
- The counters at the mark were compared between old and new: the same for the /48. For the /56 they differed by three sendings (14,700 against 13,800) while its sums began at 44; they begin at 40 again, as before, and that comparison was not repeated.
- Broken on purpose: without the cap of a network's new visitors (`NEW_VISITORS.block`) it is red with the same number as before, 20,400 against 20,000; with a smaller cap of the site it is red too. The failure is now in the `beforeAll`, so all three cases are reported as not run and the file as failed.
- Widening the door's own share of a /56 or a /48 left these three green, in the old version as in the new one. That check was made before the last rewrite of the helper.

## Done when

- No conflict marker, no unmerged path, `git diff --check` clean. `git diff --cached --check` names only blanks in run files under `autobuild/` that came with main.
- `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`: pass.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `check` was red once on the record line above and was run again after it.
- The tests of both briefs, with `person-tables`, `site-visits-tables`, `isolation/jobs`, `background`, `jobs`, `export`, `packages/config` and `tools/kpi/test/sites-server.test.ts` added: exit 0, 320 files passed and 1 skipped, 9,051 tests passed and 3 skipped. This merge skips nothing.
- Before that, once: all of `packages/db`, `packages/server/test/isolation`, `packages/server/test/sites`, `packages/site`, `packages/jobs`, `packages/config`, `packages/api-contract/test`, `apps/site`, `tools/kpi/test`: 21,211 passed, 4 skipped, 1 failed. The failure was `app.test.ts` above, repaired; the whole set was not run again.
- `pnpm test:e2e e2e/site-visits.spec.ts e2e/sites.spec.ts`: 2 passed. Its servers ended with it.

After the tests and the browser run only `docs/DECISIONS.md` changed and this report was written.

Not run: `pnpm verify` (the orchestrator's), `pnpm test:a11y`, any KPI measurement.

## Deviations

- The footer link on `/_s/c` and the header `x-door` are more than the merge strictly needs. Without them main's two new rules (every page of a website can be reported; refused robots are counted) would not hold on our page.

## Skipped

Nothing.

## For the chain session:

- `node tools/checks/frozen.mjs --reviewed` cannot pass before the merge is committed: it looks for the merge commits from HEAD and names ten merge lines, nine of main's and the new one. It named no missing review. Run it again after the commit.
- The independent review of this merge has to look at the changed record line of merge 1, and at `consent/page.ts` and `consent/routes.ts`.
- `/_s/v` and `/_s/where` are requests of a website for `measured` too. They raise the number that the alarm `sites_failing` takes its percentages of, so the same number of failing or slow pages is a smaller share where visits are kept. Nothing was changed there.
- TWS8's 3817 changes the same function as 3818: whoever comes second starts from the newest body, under a number above 3818.
