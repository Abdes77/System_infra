# TUP5S04 · Review

One problem found in the code and repaired with its cases. The rest of the step holds.

## Problems found

1. **Medium, a preview could pass as an ordinary request.** `memberContext` in `packages/server/src/personal/caller.ts` cast any signed-in context to a `TenantContext` without looking whether its access was built. A procedure with `access: 'lazy'` gets a context whose `grants` are all false until its handler calls `buildAccess`; `previewOptions` then answers null for every preview, so `personalCaller` served a preview and `personalReader` answered a user. No such caller exists today (`changes.since` is the only lazy procedure, and nothing calls the two makers yet), and the matrix would have caught a lazy procedure of the group, but nothing would have caught it for `personalReader`. Changed: `memberContext` narrows with the existing `tenantContext`, after the checks for an API key and a portal visitor (who is still told by `portalUser`, never by a missing configuration). `personalCaller` throws, `personalReader` answers null and logs `personal.reader_failed`. Two cases added in `packages/server/test/personal/caller.test.ts`; both were red on the code as built. One line in `docs/DECISIONS.md`.

## The questions of the brief

- Is there an input by which a request names another user? None found. The two makers take the context only; tenant and user come from the session and the host, and no header but the preview's is read. The probe's input names a user and it does not matter.
- Does any refusal tell why? No. Code, status and message are the contract's, without data. `FORBIDDEN` and `NOT_FOUND` differ as Q47.6 has it.
- Would a row whose `control` always answers true pass? No. It must fail for the answer to a wrong id, also where `differs` is set; "matrix coverage: a row that proves nothing fails" holds that. What the test cannot judge is the `holds` of an exception: one that is always true passes, so the reviewers of TUP1 to TUP4 have to read each `differs`.

## Left as it is

- A stored setting that is not valid is skipped by the settings registry and the default holds, so a spoiled `off_for` row would count as empty. The store refuses such a value; it is the registry's rule for every module, and frozen here.
- `personal.share` stays on without `personal.pages` (in `docs/DECISIONS.md`): TUP4's procedures have to ask for `pages` too.

## Evidence

Ran: `tup5-checks.mjs cases` on packages/server/test/personal/matrix.test.ts (21 passed) and packages/server/test/personal/caller.test.ts (18 passed as built, 20 with my cases), each twice in a row after the repair with every minimum met; `pnpm test packages/server/test/settings-module` (4 files, 30 passed); `surface` ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` ok (lint first failed on the format of my own edit, then ok); the full `pnpm verify` twice, see below. Not run: `verified` and `reviewed`, which read this report.
Planted: 15 faults, one at a time, each taken back. The brief's: `change` let through in a support session ("matrix support session: changes nothing" and 2 more); a live preview let through as `readOnlyPreview` does ("matrix preview: live", "as roles" and 2 more); `offFor` not asked ("matrix offFor", both, and 2 more); the switch not asked ("matrix stop", all four, and 3 more); the staff id as the user (3 red in `personalCaller`, 1 in `personalReader`); a procedure without rows not named ("matrix coverage: a procedure without rows ..."). My own, red: the stop of `share` alone not asked (3), the setting `share` ignored (2), `fields` judged by the setting `pages` (3), the reader answering with nothing on (2), a refusal that names the part (14), a failed settings read taken for the defaults (2), a support session refused to read (3). My own, green: the user taken from an invented header `x-user`; no test can foresee the name of such an input, so that was judged by reading. The missing access of finding 1 was a real fault, red in both new cases before the repair. All were planted before the repair; the staff id was planted again after it, with the same result.
Callers: `personalCaller` is called by the probe in packages/server/test/personal/support.ts and by caller.test.ts, `personalReader` by caller.test.ts only; no code under `src` or `apps` calls either yet, as the brief says. `allowedParts` is called by `callingMember` and `readingMember` and by caller.test.ts; `callingMember`, `readingMember` and `logReaderFailed` by makers.ts only. `tenantContext`, which caller.ts now uses, is unchanged. `personalRows` and `personalRowFeatures` are read by matrix.test.ts only.
Read: whole: packages/server/src/personal/caller.ts, makers.ts (line by line), settings.ts, switch.ts; packages/server/src/settings-module/resolver.ts and store.ts, packages/server/src/procedures/preview-guard.ts, packages/server/src/portal/context.ts, packages/db/src/personal.ts, packages/server/test/isolation/registry.ts; packages/server/test/personal/matrix.test.ts, caller.test.ts, support.ts, rows/types.ts, rows/load.ts, rows/tup5.ts; the builder's report. In part: packages/server/src/context.ts, packages/server/src/middleware/context.ts, rpc.ts and errors.ts, autobuild/SPEC.md, docs/design/part-47.md section 9.

The full verify ran twice on the same source tree (bfadd4eb91e6bcea), because `src` changed:
- First run: exit 1 in 2124 s. 2 of 90,591 tests failed, both in packages/records/test/totals-tenant-parallel.test.ts ("... that runs with parallel workers": `expected 0 to be greater than or equal to 1`). PostgreSQL started no parallel worker for the query; the test's own comment says that the server-wide pool can be busy while other files run. This step does not touch that code. Alone the file passed twice, 6 of 6.
- Second run, nothing changed: exit 0, 2,249 files and 90,528 tests passed, none failed.

That test can fail again on a busy machine in any later step; it belongs to T12D, so I did not change it.

Verify: exit 0 in 2441 s

Frozen contract files changed: none. Paths the builder was not allowed to change: none changed. Copied files: none, so no row in `THIRD_PARTY.md`. `autobuild/state.json` was already changed when I started; I did not edit it.
