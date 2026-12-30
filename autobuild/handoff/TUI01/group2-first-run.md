# Verify group 2 (S13 to S15), two full runs: red, none of it this track's

## First

30 December 2026, 04:08 to 05:47 UTC, `tui01-checks.mjs full TUI01S15` on 5bbbcf1eed (main 18e051dd6d inside), 5,931 s: 147,214 passed, 7 failed, 89 skipped.

| File | Failed | Why | Repaired in main by |
| --- | --- | --- | --- |
| packages/server-admin/test/revenue/deletion.test.ts | 4 | rows another test file leaves in the shared test database | pull request 292 |
| packages/server-admin/test/restore/imports.test.ts | 1 | a hook another file registers | pull request 292 |
| packages/ads-text/test/hardening.test.ts | 1 | 202.2 ms, limit 200 ms, under load | pull request 304 |
| packages/ads-wire-google/test/media.test.ts | 1 | stack overflow of a pattern in the test's own reader | pull request 304 |

The four files alone, right after: 360 of 360 passed. The track changes none of them. Main with those repairs is merged next, and the group is run again on it.

## Second

30 December 2026, 07:23 to 08:39 UTC, on f8eef714d8 (main b7b7de539b with 5cc3702deb inside, and nine test repairs of the keeper), 4,560 s: 154,457 passed, 1 failed, 89 skipped.

`tools/kpi/test/posts.test.ts`, "posts at Google that the check refuses for the link or the button alone", over its 5 s; alone 3 of 3 green right after (99 cases). The track does not touch it; not yet on the keeper's list.

No third run of this group alone: by orders 159 and 1123 S13 to S20 share one whole run after S20.
