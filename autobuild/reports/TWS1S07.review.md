# Review of TWS1S07: The store: versions, the yes, pause, back, stop, previews

Verify: exit 0 in 3574 s

(`.tmp/verify-TWS1S07-review.out`: `verify: ok in 3574.5 s`, `VERIFY EXIT 0`; 2300 test files passed, 34 skipped; 92083 tests passed, 63 skipped; 22:34 to 23:34 UTC. One full run, nothing red, no code or test changed after it. Before it the used database was pruned (59 test tenants deleted), then dropped and made new, so 0 test tenants before the run. The tenants of the run were not counted or pruned afterwards.)

## Found and changed

1. **Medium, repaired: a private link opened a version of a stopped site.** `openPreview` did not read the site's status; its comment left that to the gate. The gate keeps a status for 10 s, and the parameter is a plain `SiteRef` (the brief says `OpenSite`), so a caller can also reach it without the gate. Reproduced: after `stopSite` the link still gave the document. Now the query itself opens nothing while the site is `stopped`; links of new and paused sites still open, as the gate intends.
   - `packages/server/src/sites/preview.ts`
   - `packages/server/test/sites/preview.test.ts`: new case "of a paused site opens; of one that staff stopped: nothing", red without the repair
   - one line at the end of `docs/DECISIONS.md`

No frozen contract file was changed by the step or by this review.

## The four points to prove

**1. Storing the document that was handed in.** Planted three ways; each time `store.test.ts` "stores what checkSite answered, not what was handed in" went red, so no test was added:
- `input.doc` stored, everything else as it is
- `input.doc` stored and the hash after the database taken out as well
- the hash taken of `input.doc`

**2. Online without a valid yes: not found.**
- Run: 150 sites, 6 rounds each, 5 operations at the same moment drawn from yes, a second yes, yes for a test, withdraw, pause, resume, back, rename, feedback, link, `sites.clean` on versions 200 days old, flag, clear and stop. The step's own `online()` judged the rows after each round.
- Result: a site was live after 263 rounds, always with a yes for its content that was not withdrawn. Every refusal was a `SiteStoreError` or `NOT_FOUND`; no deadlock, no other error.
- Not judged there: "live and flagged" in the rounds with flags, because a flag set after the yes leaves a site online by design. The step's own tests cover a flag before the yes, before back and before resume.
- That test was a scratch file and is removed.
- Read: every statement that writes `live_approval_id` or `status` (`writeSite`, called by approve, pause, resume, back and stop) runs under the lock of the site's row. `sites.clean` writes no site row.

**3. The stand-in in production.** `registerSites()` run in a process of its own for 9 environments and 3 spellings:
- `SITES_RISK_CHECK` counts only as exactly `stand-in`. `Stand-In` and `stand-in` with a space after it set nothing, so go-live stays refused.
- Refused with `APP_ENV=production` (any case, spaces around it) and with `VERCEL_ENV=production`, whatever `APP_ENV` says.
- **Accepted** with `APP_ENV` empty, `prod`, `live` or `staging` where `VERCEL_ENV` is not `production`; `NODE_ENV=production` does not count. So a production process outside Vercel with a missing or mistyped `APP_ENV` and `SITES_RISK_CHECK=stand-in` would have it. This is the rule the brief names (`refusalApplies()`), so it is unchanged; see below.
- Check missing: go-live refused, versions are saved. Check throws or gives no list of codes: save and yes both refused with `site_check_missing`. A list with a hole in it: the save fails with a `TypeError` and nothing is stored.
- There is no time limit on a check that never answers. Nothing goes online then, but the call hangs.

**4. Private links.**
- The token is 32 random bytes; only its SHA-256 is stored. Token and hash are in no audit row or event, and nothing in this step logs them.
- Covered by the step's tests: altered, expired, other site, other tenant, another tenant with the same site id, deleted version, flagged later. Stopped and paused: item 1 above.

## Other planted faults

- Back without asking whether the previous yes still holds, and the yes without asking for a check inside the change: both stayed green. Each is a second guard: a withdrawal already empties the previous pointer (and the trigger refuses), and the missing check is already refused before the look. No test added.

## Run and read

- Run: all of `packages/server/test/sites`, `isolation/sites`, `isolation/jobs`, `config/test/limits`, `workflows/integrate` and `jobs/registry` (28 files, 482 tests passed); `--only typecheck`, `--only lint`, `--only check` (ok); the full verify.
- Read: all files of the step, migrations 4502 to 4508, `serve.ts`, `domains.ts`, `checkSite` with its copy, `canonicalJson`, most of `commitChange`'s file, `refusalApplies`, the actors of workflows and the portal. No file was copied, so `THIRD_PARTY.md` needs no row.

## For the chain session:

- **S09, who says yes:** `approveVersion` can only see `staffId` and `userId`. Two actors that are no person of the tenant at a screen pass it: a workflow that runs as a user (`packages/server/src/workflows/principal.ts`) and a signed-in portal customer (`packages/server/src/portal/rpc.ts`, `userId` is the portal user's id). Nothing calls the store from there today. The procedure has to ask for a member with `customize`, and no workflow step or portal procedure may call it. `goBack` and `resumeSite` ask for no person at all.
- **S09, ids:** a site id in capitals is accepted and goes into the event and the audit row as it was sent, so a reader that compares text misses it. Put ids in lower case in the procedure. An id that is no UUID is a database error (22P02) in the store; the contract has to refuse it.
- **S08a1:** the token is part of the address, so keep `/_s/preview/<token>` out of access logs, error reports and the `Referer`.
- **TWS12:** a version saved while no check was set can get a private link without any look (a yes for a test too, as the builder says); only go-live looks again. Give the check a time limit.
- **Settings at go-live:** set `APP_ENV=production` on the worker and leave `SITES_RISK_CHECK` empty everywhere. If the stand-in should be impossible under a mistyped `APP_ENV`, `packages/script-sandbox/src/env.ts` shows the stricter form (only `development` and `test`); the brief's rule would have to change for it.
- Nothing to report against TWS7 or TWS18.
