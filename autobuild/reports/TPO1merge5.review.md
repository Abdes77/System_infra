# TPO1, fifth merge of main (4117a9995): independent review

29 December 2026. Reviewed: the merge commit 3e451e3c3 (parents 18080cd05 and 4117a9995, common commit
44bf6a0d12) and the repairs fe0d76760 and 37f15a7eb. The reviewer made none of them. Nothing was pushed.

**Verdict: the merge is sound. No protection of main and nothing of this track is lost, and no product code had to
change. Two gaps in the tests are closed.**

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | medium (tests) | What the one sender (`connectors/send/`) makes of main's new answers of `refreshConnection` was not proven: the wait after failures that pass (`oauth_refresh_unavailable`), a pause (`oauth_refresh_paused`, also for `too_many_redirects`, which used to be a thrown error), a connection marked `oauth_refresh_refused` that a later yes heals. The code was right | 9 cases in `packages/server/test/connectors/send/hooks.test.ts` ("a renewal that brings no token") |
| 2 | medium (tests) | Main's checks under the row lock (lease, connector) together with our `refresh_ends_at` and scopes were not proven for a posting connector while a renewal is at the vendor. The code was right | 10 cases in `packages/server/test/connectors/social-connectors.test.ts` ("while a renewal is at the vendor"): a new sign-in wins over the late answer; a row that got another connector takes no token, mark, pause or wait |
| 3 | info | At a renewal, an unusable `refresh_token` counts as none sent (main), so an end named beside it is stored for the refresh token that is held (ours). That is the rule for Google, whose renewal names no new token. No answer of a vendor is known where it would be wrong | left |
| 4 | info | With `onlyAsked`, a renewal whose `scope` is a text with none of our words stores an empty list; for the other connectors main keeps the held scopes when the text cannot be read. It is this track's decision (TPO1S05), older than the merge | left |
| 5 | info, for the briefs | `callConnector` of main repeats only a read after a 401, and only under the same sign-in. The sender repeats a write too and takes the token of a newer sign-in. That is how main's own advertising sends, so the merge lost nothing, but a post sent twice is seen by everybody: the step that publishes should decide it | left |
| 6 | info | `result.code === 'response_too_large'` in `connectors/send/token.ts` is no longer reached: main answers it as a pause | left |

The cases of 1 and 2 pass on the merged code as it stood. That they hold something was tried by breaking the code, one
place at a time, and putting it back. Caught: `checkRefused` switched off (6 cases red), the lease not compared (2), a
renewal without the dialect (14), without `asked` (1), our own words not cleaned (1), the end lost at a renewal that
names none (14), the sender without the wait for a passing answer (8), no wait after failures that pass (1),
`too_many_redirects` thrown (1). Not caught by these two files: the comparison of the connector in `storeTokens` alone;
the secret box, sealed for the connector, does not open then and gives the same answer.

## 1. Sign-in

- `start.ts`, `callback.ts`, `revoke.ts`, `registry.ts`, `call.ts`, `connectors/store.ts` are main's, byte for byte.
  `flow.ts`, `refresh.ts` and `store.ts` were compared line by line with both sides and the common commit: apart from
  the lines both sides changed, each holds exactly main's changes and ours.
- Order in `refreshConnection`: host check, lease, row read again, `signInTarget`, client of that row, box, request,
  `ensureRefreshLease`, vendor, `readTokenAnswer`, `cleanTokenAnswer`, store. As in main. The dialect enters only at
  the reading; the dialects of advertising have no member that changes a renewal.
- `cleanTokenAnswer` keeps `refreshEndsAt`, and the scopes of `onlyAsked` go through both cleanings.
- `storeTokens`: connector, flow, lease, host, box, in main's order; `refresh_ends_at` is written in main's statement.
  Mark, pause and wait leave it as it is. `updateConnection` deletes the whole row, so no end outlives its sign-in.
- The sender: every answer of `refreshConnection` that is not transient is in `REFUSALS`, or is a code of the gate that
  only a mistake of ours brings about.

## 2. Tests, checks, lists

- Every test title in the sources of main and of this track was looked for in the merged tree. Gone from main's: 8, all
  renamed or recounted (the key list, two counts of `tenant-tables`, one of `ads-pace`, three of `oauth-dialects`, one
  of `registry`); their cases were read: they run for more connectors and keys than before, and the unknown key
  `ads-pace` gave up is refused in `send/vendors.test.ts`. Gone from ours: only titles main itself changed.
- Every file only one side changed equals that side, but for `feature-keys.ts`, the count baseline and the files the
  repairs name. In every file both sides changed, each line of either side is there, but for the joined lines, which
  were read one by one.
- `tools/test/count-baseline.json`: no file of main is missing; the 10 names that are gone are the renamed ones. The
  19 new cases are not entered: the comparison lists added tests and refuses only lost ones.
- No golden file, limit or allow list differs from the side it comes from. `BEFORE` in `tpo1-e2e.mjs` is 235, which
  `npx playwright test --list` confirms (235 tests in 80 files).

## 3. Keys, tables, contracts

- The eight `posts.*` keys stand at the end of both files in the same order and are off unless granted; both test plans
  leave them out. `post_channels` is `keep`; the export names all its columns and both new ones of `integration_oauth`.
- Migrations 5800 to 5806 and 5808 are new files; none of main's was changed. No procedure of ours, so no rule row.
- Frozen files reviewed, by full path:
  - `docs/contracts/tenancy.md`: the merged text is main's with §1.7 and the five rows of §3 of this track, nothing
    else; the merge line in `docs/DECISIONS.md` names the hashes of the two parents as they are (`ef8ba1f3…` and
    `14235770…`). The older merge line of this track became a change record because main's own line names `9017299c…`
    as a parent already; the text it stands for is unchanged and its reason is written there.
  - `packages/db/test/contract/platform-api.test.ts`: as before the merge, main did not change it; its records stand.

## 4. Shared documents

Every line of both sides stands in every document both changed, but for the one record line named above.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm typecheck` | 0 | |
| `pnpm lint` | 0 | warnings and infos, no error; once 1 for the format of a new case, corrected |
| `pnpm check` | 0 | 46 checks, 255 fixtures |
| `vitest run packages/server/test/connectors` | 0 | 1,411 passed, 36 files |
| `vitest run packages/server/test/procedures/connections packages/server/test/isolation/oauth` | 0 | 97 passed, 3 files |
| `vitest run` of the two changed files with `connectors/send`, three files of `isolation`, `tenant-tables`, `platform-api`, `post-*` and `ads-pace` of `db`, the feature contract, `server-admin/test/{fleet,lifecycle}`, `config`, `tools/checks/test/frozen`, `tools/test` | 0 | 5,133 passed, 147 files |
| `node tools/checks/frozen.mjs --reviewed` | 0 | before this report 1, for this report alone |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | |

## Not checked

The whole `pnpm verify`, the browser suite and the other test groups of the merger's report (by order; their numbers
are his). No vendor was called. The files under `autobuild/steps/` and `autobuild/handoff/` were not read, but for `tpo1-e2e.mjs`.
