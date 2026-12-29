# T11F: notes for closing (written at the pause of 22 December 2026)

Lines still to add at closing (finding ids carry the track id); then this file moves to autobuild/archive/T11F/.

+- T11F (19 Dec): when `pnpm verify` times out at the gate, `ab.mjs` leaves its `pnpm test` / `vitest run` tree running (parent 1); the next attempt's verify then shares the CPU and times out too. Seen twice on T11FS02/T11FS02a; the orphans were stopped by hand. Tooling (`autobuild/ab.mjs`), not the track's to change.
FABLE_OWED_TRACK pending rows (add at closing):
| T11FS01 | independent isolation review of purge_order, purge_tenant_batch and tenancy §1.7/§2.5 (done on opus high) | `git log --oneline --grep '^T11FS01'` |
| T11FS02 | build attempts 3 and 4 (the ladder's fable/high attempts; run on opus high) | `git log --oneline --grep '^T11FS02'` |
| T11FS05 | independent review of the deletion operation (done on opus high) | `git log --oneline --grep '^T11FS05'` |
| T11FS08 | independent review of the export from a Neon branch (done on opus high) | `git log --oneline --grep '^T11FS08'` |
| T11FS09 | independent review of the archive runs, the owner's drop and retained expiry (done on opus high) | `git log --oneline --grep '^T11FS09'` |
| T11FS10 | independent review of the staff procedures and their permissions (done on opus high) | `git log --oneline --grep '^T11FS10'` |
FINDINGS (low, T11FS13 review): a lifecycle slice that ends without a checkpoint for lack of time resets the operation's attempts to 0, so a failing operation could be tried more than 5 times; loses no data.
FINDINGS (low): packages/server/test/isolation/changes.test.ts `feed.expire()` can hit a 1 s lock timeout under load (seen 22 Dec).
| T11FS14a | independent review of the archive drop's new lock order (done on opus high) | `git log --oneline --grep '^T11FS14a'` |

Also at closing: `autobuild/COORDINATION.md` sections 3 and 7 (merge main once, open the PR, wait for
GitHub's verify and e2e, tell chain B "ready to merge", then no push until the PR is at the head of
the lane). The PR text names the test fix outside the track,
`packages/server-admin/test/plans/billing-policies.test.ts`.

Running the gate: up to 45 min, so in the background, repeated while it prints `"result": "running"`.
Local Postgres runs with fsync, synchronous_commit and full_page_writes off (throwaway data).
