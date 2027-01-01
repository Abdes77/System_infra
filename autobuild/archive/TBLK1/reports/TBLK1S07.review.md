# Review of TBLK1S07 · The seam in the browser, and the key

No changes needed.

Third attempt, on commit 075541f4ba: the builder's work, the repairs of the two earlier reviews and three merges of main. I changed no file but this report. Independent review of the frozen contract: accepted.

## The frozen contract

- Changed frozen file: `packages/blocks/test/contract/hooks.test.tsx`.
- Only cases were added, with the imports they need: 99 lines added, none removed. The file's sha256 (`f7abd528…`) is the one in `tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md`.
- The clause is additive: `modules` is an optional member of `BlockRuntime`, so every runtime of today is still valid. No hook of today reads it. The four new hooks answer `unavailable` without it, and the added cases pin both.
- The step changes nothing in `docs/contracts/**`: the files are those of the merged main (0a1f28e748). The lines that differ from the step's base came with the merges.

## What the earlier reviews repaired, read again here

These repairs are in HEAD. I read each one and found it right.

1. **An `await` of the client gave back a client whose `call` was not guarded** (medium). `withCall` in `apps/client/src/module-call.ts` now gives no `then`. It has a test.
2. **`blocks.general` was in the shared test plan `standard`** (medium, tests only). It is now excluded in `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`; `docs/HOWTO.md` names both lists.
3. **Three slow or order-dependent tests of other parts.** `packages/ads-wire-linkedin/test/results-generated.test.ts` is split in two cases over the same 2,400 results, with the same share of named refusals asked of each half. For `lock-order.test.ts` and `export-delete.test.ts` main's own versions were taken (TBLK1-F2 in `autobuild/FINDINGS.md`). I did not run these three; GitHub's run covers them.

## What I tried and checked

- **Making `call` send something the catalogue does not name.** A temporary test, deleted again, tried 15 values: `String` objects, objects with a `toString`, a retired name, `call.call`, encoded and null-byte spellings, `..`, numbers and a symbol. It tried them on `api`, `previewApi`, the client that `withoutUnpublished` wraps for a preview, that one behind an `await`, and an object made from `api`. All were refused with `NOT_FOUND` and no request was sent. A catalogue that fails to load rejects and sends nothing.
- **A preview.** The wrapped preview client still has `call` as its own property and still sends `x-config-preview`.
- **The tests catch a missing guard.** With the catalogue check switched off for a moment, 19 of the 26 cases of `apps/client/test/module-call.test.ts` failed. The file was put back.
- **A page of today.** Nothing provides or reads `modules`, and nothing calls `call`, so no request and no render is added. `cost.test.tsx` compares the requests of four pages of `templates/crm`, and its last case shows that loading a catalogue would be seen. `readingRuntime` of `AnswerScreen` names its members one by one and does not pass `modules` on (read; no test names it).
- **The shell.** 341.78 kB, limit 350. The merged main (0a1f28e748), built the same way, has 341.17, so the whole track adds 0.61 kB, inside the 2 kB of KB4. The 348.92 in the builder's report was right on its own base; main has shrunk since. The catalogue and its function are two lazy files (0.05 and 0.11 kB), in no file of the shell.
- **TBLK2, TBLK3 and TBLK4.** From the design and the parts of their specs that the brief names, each fits by adding members and changing none. Examples: `truncated` and the default sort of a view, asked args in the options of `run`, what an operation answers besides a row.
- **The key.** `blocks.general` is last in both lists, its description ends in "off unless granted", and it is in no plan, no seed and not staff-only.
- **The staff app.** `apps/admin/src/module-call.ts` reads the staff catalogue only. Its dependency on `@erp/module-registry`, outside "Owns", is needed and reported.
- **Copied code and secrets.** None, so no row in `THIRD_PARTY.md` is due.

## Commands, on this code

- `pnpm test packages/blocks packages/runtime apps/client apps/admin packages/config/test/feature-texts.test.ts packages/api-contract/test/contract.test.ts tools/seed/platform.test.ts` with `VITEST_MAX_WORKERS=2`: 404 files, 8,830 tests, all passed (698 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. With `--reviewed` it needs this report, so it was not run.
- `pnpm bundle:report`: `pass: true`.
- Full verify: not run here, as the brief says. GitHub's run 52764464508 ended with success on exactly this commit.
- `autobuild/steps/tblk1.sh`: not changed by me. The working tree holds the track session's own change to `lanes` (one lane after the other, two test workers); it drops no command, test or limit.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/tblk1.sh`
