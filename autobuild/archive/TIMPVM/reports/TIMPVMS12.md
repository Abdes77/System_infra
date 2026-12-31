STATUS: DONE

# TIMPVMS12 · Documents after the outside reading

Documents and one description. Nothing was committed, nothing checked against Microsoft.

## What was written

- `docs/HUMAN_TODO.md`: a sentence before 12.TIMPVM-1 (start with Microsoft's terms, 12.TIMPVM-3; nothing renumbered).
  12.TIMPVM-1: one app with the permissions of both connectors (`Calendars.ReadWrite` added, 12.TSCH2-2), and the new
  secret made before the old one ends. 12.TIMPVM-6: no customer before TIMPVH and before TIMPVM-F3 is repaired; test
  account with made-up contacts; look at the length of the code (L4).
- `packages/config/src/features.ts`: the description of `intake.microsoft_contacts` says "for no customer before TIMPVH".
  It still ends "never writing; off unless granted", which the connector's test asks for.
- `docs/design/part-40-sources.md`, "Known gap until TIMPVH": the `http` comparison does not hold for a connector that
  signs a person in.
- `docs/THREAT_MODEL.md`: new section at the end (whose data, M2, one app, client secret, `common`, "remove", the
  refresh job, N3, 404), referring to TIMPV1's.
- `docs/ARCHITECTURE.md` (track section): the shared app, `signed_out` also from our own secret, where notice and object
  texts stand, "Who can reach it". No sentence on `too_many_folders` was touched.
- `docs/BUILD_REPORT.md` (track section): TIMPVMS10 to 12, TIMPVMS13 named as being repaired in its own step (report
  `autobuild/archive/TIMPVM/reports/TIMPVMS13.md`), no customer before TIMPVH. Corrected as stale: the finding in
  `run.ts` is repaired; the notice codes have texts. "Nothing was checked against Microsoft" stays.
- `autobuild/FINDINGS.md`: TIMPVM-F3. `docs/DECISIONS.md`: six `- TIMPVMS12:` lines.

## L1 to L4 and N3

| Finding | Outcome | Reason |
| --- | --- | --- |
| L1 sign-in never run end to end | built (TIMPVMS11, `microsoft-signin.test.ts`) | |
| L2 grant lives on; connection kept alive | refused to build; written down | Microsoft has no address to take back one grant; no disconnect screen exists; ending the connection after an import is TIMPVW's |
| L3 threat model unchanged | built (this step) | |
| L4 code longer than 2,048 | a line in 12.TIMPVM-6; bound not raised | no real code seen; `callback.ts` is another track's |
| N3 mark does not say whose mailbox | refused in the source and kit; owed by TIMPVW | neither sees the account of an earlier read |

## `invalid_client` on a refresh, today

It still marks the connection (read in the code, not run). `packages/server/src/connectors/oauth/flow.ts` line 403 turns
any `error` member into a code; `refresh.ts` line 230 `if (!answer.ok) return refused(answer.code);`; `refused` (line
198) calls `markRefreshFailed`; `failedNow` (lines 108 to 111) then keeps a code-flow connection unrefreshed until a new
sign-in. The shared client secret makes this hit `microsoft_calendar` connections too. That Microsoft answers an expired
secret with `invalid_client` is from memory.

Also confirmed by reading: `callback.ts` takes the state (line 273) before it rejects a long code (line 289).

## Commands (with TIMPVMS13's unfinished work in the tree)

- `pg_ctlcluster 16 main start` (already running), `node tools/db/ensure.mjs`: `db ok`
- `node tools/verify.mjs --only check`: exit 0 (214 fixtures of 40 checks, check ok)
- `node tools/verify.mjs --only typecheck`: exit 0
- `pnpm exec vitest run packages/config packages/api-contract`: exit 0, 71 files, 1,817 tests passed
- `pnpm exec vitest run microsoft-connector.test.ts tools/seed/platform.test.ts -t "feature|seed|platform"` (full
  paths): exit 0, 11 passed, 124 skipped by the filter
- `node tools/verify.mjs --only lint` (not in the gate): exit 0 (92 warnings, 45 infos, none looked at)
- Not run: the full `pnpm verify`, browser tests, any live check.

## Deviations

- 12.TIMPVM-6 also waits for the repair of TIMPVM-F3; the brief names TIMPVH only, the outside reading asks for both.
- From memory, and marked so in the documents: two client secrets are valid side by side; a Microsoft token may carry
  permissions the same person allowed the app before (so a contacts token might write their calendar). Neither tried.

## Stays open

- TIMPVM-F3 (`refresh.ts`, track TOAU); TIMPVH; TIMPVW (account beside the mark, ending the connection after an import).
- TIMPVMS13: its report did not exist when this one was written. BUILD_REPORT says "being repaired"; once it is done,
  that sentence and its table may get its result.
- `.env.example` and `autobuild/handoff/TIMPVM/NOTICES.md` were not touched.

No process of mine is left running (the database cluster was running before).
