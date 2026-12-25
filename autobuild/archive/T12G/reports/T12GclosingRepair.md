STATUS: DONE

Verify: exit 0 in 1555 s

Closing repair of track T12G on `claude/final-build-t12g-a`, after the merge of `origin/main` (d2a667353). Nothing is committed.

## What changed

- `packages/server/src/procedures/audit.ts`: rows of kind `offline_working_set` lose `before` and `after` for a reader without `customize`, by the same line that cuts module settings (`CUSTOMIZE_KINDS`). `audit.list` and the export both answer through it. Repairs SHOULD 1 of `T12Gfable-second-look.review.md`.
- `packages/server/test/procedures/audit.test.ts`: new case "cuts the stored filter, which may name a hidden field, in the list and both files". It seeds a set, a change and a removal of a working set on deals whose filter names the amount. The auditor (reads deals without the amount, no `customize`) sees `{ typeId }` only, in the list, CSV and JSON lines; the admin still sees everything.
- `docs/THREAT_MODEL.md`: the bullet that called the finding open is removed from the residual risks. The table row "File names, setting values and counts in the log" now names the threat and the control.
- `docs/DECISIONS.md`: one line `- T12G closing: ...` at the end.

The case was seen failing first, for the intended reason: the auditor's details held `before` and `after` with the amount's field id and the compared value (1 failed, 21 passed).

## What main brought (`git diff b72034c57 origin/main`)

- Under `packages/*/src` main added files in three new packages only: `ads-wire-linkedin`, `ads-wire-meta` and `ads-wire-tiktok` (108 files). No file under `apps/` changed, and no migration or SQL file.
- `audit:` writers added: none. I searched the added lines for `audit`, `commitChange`, `insert into`, tenant openers and `@erp/` imports; the only matches are TikTok status names such as `AD_STATUS_AUDIT`. I did not read the 108 files in full.
- `packages/server-admin`: nothing changed, so there is no new request-path code that opens a tenant.
- So no repair and no test was needed for this item.

## Commands

| Command | Exit | Time |
| --- | --- | --- |
| `pnpm test packages/server/test/procedures/audit.test.ts` (before the repair) | 1, as intended | 25 s |
| `pnpm install --frozen-lockfile` | 0 | 2 s |
| `pnpm test packages/server/test/procedures/audit.test.ts packages/server/test/procedures/audit-export.test.ts packages/server/test/isolation/audit-log.test.ts packages/server-admin/test/tenant-access` | 0 (4 files, 80 tests) | 17 s |
| `pnpm verify` | 0 (1,586 files and 62,384 tests passed; 26 files and 48 tests skipped) | 1555 s |

No test failed in the full run; `request-path.test.ts` passed too. The run is longer than the 1,000 s gate limit, as the track's earlier full runs were (1,793 s at the merge of 22 December). Code, tests and the two documents were not changed after it started; only this report was written after it.

Deviations: the threat model's line is not reworded in place but moved, since a closed finding is no residual risk.

Skipped: `pnpm test:e2e` and the KPIs, left to the orchestrator as ordered. No server is running.
