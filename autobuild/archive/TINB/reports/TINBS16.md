STATUS: DONE

# TINBS16 - Documents for track TINB

## Done when

- `pnpm verify` exits 0: `verify: ok`, 689 test files passed, 25881 tests passed (second run; the first was cut at my own 590 s timeout, not a failure).
- `grep -q '^## Add an inbox channel' docs/HOWTO.md && grep -q '^## Final build, track TINB' docs/BUILD_REPORT.md`: both sections added, grep succeeds.
- `inbox.leads.timeline` is in the procedure table of `docs/ARCHITECTURE.md`; `inbox.leads.list` is in `autobuild/UI_DEFERRED.md` (five rows of "Screens for later" under a new heading of the section for screens deferred until mockups).
- `node tools/checks/report.mjs --extras` ("report: ok"), `owner-docs.mjs` ("owner-docs ok"), `findings.mjs --report` ("findings ok") and `pnpm check:licences` ("licences ok: 744 packages") exit 0.
- `git diff --numstat HEAD` on the five docs: 73/0 ARCHITECTURE, 26/0 BUILD_REPORT, 10/0 HOWTO, 19/0 RUNBOOK, HUMAN_TODO unchanged: 0 deleted.

Also added: RUNBOOK "Inbox: a channel in error", "Inbox: routes out of step", and "Inbox: personal data and deleting a tenant" (identities and keys erased by T12I; `delete.ts` removes `platform.inbox_routes` since TINBS01).

HUMAN_TODO: line 9.TINB-1 checked; it holds the four variables and `pnpm test:live inbox-email`; complete, unchanged.

THIRD_PARTY.md: compared every file in `packages/**` and `tools/**` that mentions the source repository with the rows; none is missing and no cell is empty (the licence check passes). No change needed. `inbox/locales/en.json` contains only the word "unsupported", not a ported file.

Deviations: none.

Skipped: live mailbox check (`docs/HUMAN_TODO.md` 9.TINB-1, `pnpm test:live inbox-email`).

For the chain session: `autobuild/designs/tinb.md` still names the erasure and tenant-deletion line as T11F's. It is now written in `docs/RUNBOOK.md`; deleting a tenant has removed `platform.inbox_routes` since TINBS01, so the design line should say that only the erasure of one person (T12I) is open.
