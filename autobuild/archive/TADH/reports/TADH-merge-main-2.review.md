# TADH: independent review of the second merge of `main`

**Verdict: the merge is good after one repair, with one line outside my reach still to delete.**

- Repaired: the first hop of a TikTok sign-in answered `500` while the tenant's database was being moved, restored or was at its cap (low severity).
- Open, one line: the merge brought back a row of `autobuild/FABLE_OWED.md` that `main` had removed (see "What stays open"). A reviewer may not edit that file.

Reviewed: merge commit `f5c4e8d62` (track `ac59a6936`, main `21abb65dc`, base `869ea4c4d`), with `1d9234f8a` (readings only) on top. The reviewer had not seen the work.

## 1. Nothing lost, doubled or weakened

- Every code conflict was read in full in `git show --remerge-diff`. Each keeps both sides, main's entries first.
- A line count over the 42 files both sides changed (base, both parents, merge) found nothing lost or doubled in code. Files changed on one side only equal that side. The one defect is the `FABLE_OWED.md` row.
- `docs/DECISIONS.md`: no line of either parent is missing.
- `registry.test.ts`: main's assertions for `readError` and `raw` and both changed titles are kept. No assertion was weakened.
- `docs/security/findings.json`: no id twice; 34 closed, 7 accepted, 2 open, as `docs/BUILD_REPORT.md` says. The CF-8 row of the threat model holds both texts.
- No key twice in the seven JSON files checked (locales, kpi, suites, findings lock, server `package.json`); 169 distinct entries in `client-role.extras.json`.
- Contract files: `packages/*/test/contract/**` and `docs/contracts/**` are identical to main's. The track changed none.

## 2. Does what merged without conflict fit together?

One gap, repaired (section 4). By reading, these fit:

- **Hosting, restore, standby:** the restore list names `ads_pace_tenants` and `ads_alarms`, and deleting a tenant removes its rows. On the local database the standby tool lists all five `ads_*` tables and reports none that cannot be copied.
- **Database functions:** all ten `ads_*` functions have a fixed `search_path` and no public right. The five `ads_manager_*` ones are for the client role only. All ten are in the admission and isolation lists.
- **Staff procedures:** coverage, audit redaction, the read-only list and main's error answers cover `advertisingManagers.*`.
- **Jobs:** `ads-managers` is in the cron list and reads platform data only. The OAuth refresh job takes the ads connectors from the registry.
- **Guards of main:** the network allow-list applies to an ads sign-in at the finish hop. Data sources and imports refuse the ads connectors. The transport does not bypass a guard: it sends through the gate, and a database error after a request was sent cannot turn into "try again".
- **`packages/egress`:** the request size limit is still used only by the transport and the gate's adapter. main's WhatsApp and Meta messaging operations set only a response limit.
- **Variables:** the track's `OAUTH_META_ADS_*` and main's `META_APP_*` are separate names, with no clash.
- Tags and actions (T12D), left roles and generated tables (TS10A) do not touch the transport.

## 3. The golden test of the sign-ins

`packages/server/test/connectors/oauth-golden.json` is byte for byte that of `4cf7f6fe8` ("TADHS02: ..."): blob `eda5e1ca9656406cfb1c43284336f497505eb475` there, at HEAD and in the working tree. `oauth-golden.test.ts` is the same blob too. It passed in the run below.

## 4. What I changed, and why

**`packages/server/src/routes/oauth-callback.ts`** (low severity). For a query with an `auth_code` (TikTok) the track made the first hop read the tenant's database. main's hosting guard and the cap on database work can refuse that read, and the hop's own `catch` knew only "database unavailable", so it answered `500`. It now answers like the app's `onError`: `503 TENANT_MOVING` with `Retry-After: 30`, or `429 TENANT_BUSY`; a wrong database writes its one log line. The state is not used up, so the same address works again.

**`packages/server/test/connectors/oauth-tiktok.test.ts`**: three cases added (tenant `incoming`, tenant `restored`, cap reached). Each checks status, code, `Retry-After`, `no-store` and `no-referrer`, then finishes the sign-in with the same state. All three failed with `500` before the repair. No existing assertion was changed.

No contract file changed.

## 5. Commands

| Command | Result |
| --- | --- |
| `vitest run .../oauth-tiktok.test.ts` before the repair | 3 failed, 60 passed |
| the same after the repair | 63 passed (exit code not recorded; the next row includes this file) |
| `pnpm test packages/server` | exit 0: 777 files and 14,287 tests passed; 23 files and 39 tests skipped |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0, 191 self-test fixtures of 37 checks |

Typecheck, lint and check ran while the server tests were running.

Not run by me: the full `pnpm verify`, the browser suites and the KPI gates. The track session ran them before this repair. I left out `pnpm kpi:k1 --gate` because the repair changes how a refusal is answered, not a guard nor `packages/db`, `egress` or `config`; the isolation tests of `packages/server` are in the run above.

## 6. What stays open

1. **`autobuild/FABLE_OWED.md`, line 453:** delete the row that starts `| part 45 | design review |`. main took it off the list in `270ac5a8c`, and line 10 of the file says that review is done. Left in, the review looks owed again.
2. The finish hop answers any thrown error with "sign-in failed" on the settings page, also while a tenant is being moved. That is main's own choice, unchanged here.
3. The track's known open points (TADH-F8, F-38, no live call to a platform yet) are as `docs/BUILD_REPORT.md` states them.
