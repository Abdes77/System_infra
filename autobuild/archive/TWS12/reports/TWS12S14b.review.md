# TWS12S14b · Independent review (the merges of `main`, the repairs after them, the main domain at a deletion)

Done on Opus 5.6 by a reviewer that built neither the step nor the merges. The second look at the guard code is in `autobuild/reports/TWS12S14b.fable.review.md`.

**Verdict: PASS, on the condition that the four new cases pass (they have not run yet). Four small repairs, none in the product's behaviour.** Nothing of `main` or of this branch was lost in the merges. No other name can slip into the way of the main domain. No test was loosened.

## Found

| | Weight | What | Done |
| --- | --- | --- | --- |
| B1 | low | The cases of the main domain did not show two of the questions asked of them: APP_DOMAIN written in capitals, with a port, a dot or blanks, and two runs of the job at once | `packages/server-admin/test/lifecycle/names.test.ts`: "stays however APP_DOMAIN is written" (two rows) and "two runs at once end both rows and ask for neither name". By reading the code does both; the cases have not run yet (below) |
| B2 | low | `packages/api-contract/src/contract/sites.ts` said that `rate_limited` is one code for two waits. There is a third: `approve` and `withdraw` answer it above 30 of each in an hour, on the path `siteId` | the comment names it, and says which two cannot be told apart |
| B3 | low | With the block "the stand-in of the network" of `kws23.test.ts` two cases went that TWS1's tests of `cache.mjs` do not have: a status the network does not keep, and an answer that may not be kept leaves the old page for errors. KWS23 rests on both | one case in `tools/kpi/test/sites-server.test.ts`; `cache.mjs` does both |
| B4 | low | WS-8 in `docs/THREAT_MODEL.md` said that `GET` and `POST` of `/_s/report` are "behind the door". Only what a `POST` sends goes through it; the `GET` has the limit of `report.ts` | the words |
| B5 | note | The builder's report says "no migration number twice". Two are, 0646 and 5997, each with two files, and both pairs are `main`'s own. None of ours meets one of `main`'s | nothing |
| B6 | note | The line `Guard code changed after S14:` names every file of S14's list that changed. It leaves out files beside them on which this track rests too: `packages/server-admin/src/app.ts`, `packages/server-admin/src/auth/instance.ts` and `user-store.ts`, `packages/server-admin/src/lifecycle/names.ts` and `operations.ts`, `packages/server/src/domain-notes.ts`, `packages/server/src/sites/secrets.json`, migration 6003 | read, as far as this track rests on them: the second report |

## (a) The merges

- Each merge was made again by Git and compared with what was committed (`git show --remerge-diff`), so every line somebody decided by hand was read. Then, by a script of my own, for each of the 65 and 13 files both sides changed: the lines each side added and took off since the base, against the lines that stand. What differs is what MERGE.md names, and nothing else. No file of `main` is missing in either merge.
- `packages/server/src/sites/register.ts`: right. The stand-in only where it is asked for and allowed; the real look in every other case, also where it was asked for and refused. `register.test.ts` asks for both.
- `packages/server/src/sites/store.ts`: right. The minute's limit stands before the check and the look, the refusal of the look goes through as it is, `onlyAPerson` comes first in `approve`, `resume` and `back`. Ending a stop does not use `resumeSite`, so staff are not locked out of it.
- `host.ts`, `pages.ts`: ours, `main` did not touch them. `preview-pages.ts`: `main`'s, byte for byte.
- `packages/server-admin/src/lifecycle/delete.ts`: our three deletes stand after `site_domains` and before the tenant's row, in the one transaction. The phase `names` comes before it and only holds.
- `packages/server-admin/src/procedures/payments.ts`: `closedTenant` is `main`'s, `assertFresh` is ours; the cancel asks it before it looks at the company, as before.
- `notifications/kinds.ts`, `render.ts`: `main`'s `titleKeyOf` and `bodyKeyOf` and our language in `bodyDetail` are both there.
- `docs/contracts/tenancy.md`: 1.7 has both halves, section 3 all rows; the hash is the one in the manifest and in the merge line.
- Counted in the code: `FLEET_RULES` 33, `LIFECYCLE_RULES` 15, together 48; 6 schedules that may wait; 270 functions of the client role in the list of `client-functions.test.ts`, none twice, and none granted in a migration that the list lacks; 4 migrations of ours, no older one changed.

## (b) The main domain when its company is deleted

`isMainDomain` asks for the kind `site` and for exactly `appDomain()` or `www.` before it, and only when that is a hostname.

- **A company that names its own domain so:** `reserved()` refuses both names, and all below, on the three surfaces before the database is asked. A row of the kind `site` with one of them comes from `site_domain_give_main` alone, which `erp_client` may not call. A name that a company had before the platform took it as APP_DOMAIN would stay at the hosting; it is the platform's own by then.
- **Another kind:** goes as before (case). **APP_DOMAIN empty or wrong:** every name goes as before (case).
- **Capitals, a port, a dot, blanks:** `appDomain()` takes them off, and the column holds only small letters. The same function builds the names that staff give, so the two cannot differ (B1).
- **Two runs at once:** the lease of 6003 is taken before the question and the row ends only with it, so the second run does nothing. Without a request to the hosting there is none that could come late.
- **The others:** note, 20 seconds, hosting, row, as `main` has it. The note of who held a main name, which `domain-notes` may have written, hinders nobody: `site_domain_give_main` asks none.
- While a run has the lease the next company gets `hostname_taken`; a moment later it has the names.

## (c) The tests changed because of the merge

- **`packages/server/test/sites/risk-look.test.ts` still proves what it did.** `saveMany` moves `Date` of this process and no other clock. The places of the look are counted in `platform.door_marks` by the database's clock. In "the 61st new document" both limits would answer with the same words, so I followed the three late saves: they run on the real clock, whose minute is another than the one kept for the website, so their count begins at 0 and the minute's limit would let them through. What refuses them is the look's. 31, 60 and 200 saves, 60 looks, 140 refusals: unchanged.
- `apps/admin/test/sites-one.test.tsx`: the faked server answers the sign-out, as the real one does, and nothing else. What is expected is unchanged.
- `names.test.ts`, `main-domain.test.ts`: cases added, none changed.
- `main-domain-apart.test.ts`: 404 in the place of 405 is what `main` answers. It says less, and the `POST` beside it that succeeds makes up for it in the client; for the staff API `packages/server-admin/test/security/F-07-08-09-admin-api.test.ts` does. The list of cookies got one more. The prefix is taken off in both forms; that it is `__Host-` is asked in `packages/server/test/security/F-17-host-cookies.test.ts`, not here.
- `staff-attacks.test.ts`: stricter than before, each refusal by its code.
- The two alert-rule files: the numbers are true by the code.

## (d) The sentences of TWS1

The look is this track's and stands in the next section, and where none is set nothing goes online: true by `judgeYes` and `lookAgain`. WS-8: B4. "SR-7 and SR-8 are closed (the rows above)": both rows are there, and the code is in `main`.

## (e) KWS23

`networkCache` keeps by host and path, for `max-age` from the end of the answer, and shows an old page on errors, as the old one did. It also obeys `Cache-Control`, as the network does. `x-vercel-cache` has the same three words, which the notebook counts. Nobody else used `kws23-cache.mjs`. I did not measure.

## Run, and only read

- Run: `gate.mjs merged TWS12S14b`, `tools/checks/frozen.mjs`, `blocks-first.mjs`, `e2e-gate.mjs` (all exit 0); `biome check` of the changed files; the new case of `cache.mjs` by a script; the comparisons and counts above.
- **Not run: no test file at all.** The machine's lock was not to be had within a minute at any of four tries. So the new cases (B1: three, B3: one) are written and not yet run. They want one run before this is committed: `pnpm test packages/server-admin/test/lifecycle/names.test.ts tools/kpi/test/sites-server.test.ts`.
- Only read: everything else, `risk-look.test.ts` too. No typecheck, no whole lint, no browser suite, no K1, no KWS23.

## Frozen files

- `docs/contracts/tenancy.md`, changed by the two merges only, each with its merge line in `docs/DECISIONS.md`. The step and this review changed none.

No file was copied from elsewhere; no new package.
