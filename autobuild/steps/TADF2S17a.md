# TADF2S17a · [after TADR] The door: finding TADF2-door-2

A step of the door (`transport/`), read by the isolation review TADF2S18 directly after it. **It guards one tenant from another: change as little as possible.**

## Outcome

Finding **TADF2-door-2** (low, isolation, how the door reads a request body) is repaired. The repository is public and the finding is not repaired in `main` (board order 685), so this brief does not say what it is. **The track's session gives the builder the finding word for word in a message before the step starts.** It has it from the chain session (messages of 25 December 2026) or asks there again. A builder who does not have it writes `STATUS: BLOCKED`, "details of TADF2-door-2 missing", and guesses nothing.

## Read

- `autobuild/steps/TADF2-common.md`; the message with the finding
- `packages/server/src/advertising/transport/accounts.ts`: `Look` whole, `parsed`, `named`, `checkTenant`; `packages/server/test/advertising/transport/meta-lead-id.test.ts` (the form of the cases)

## Owns

- `packages/server/src/advertising/transport/accounts.ts`
- `packages/server/test/advertising/transport/door-2.test.ts`
- `autobuild/reports/TADF2S17a.md`

## Settled

- Cases first and red, then the repair. The door gets stricter only: no request that was refused before may pass now.
- Every built request of all five wires (what `build` returns, not the written fixture) gets the same answer as before; the numbers stand in the report.
- Other tracks change `accounts.ts` too (TADL2 among them): smallest change, and a section "Merge notes:".
- Report, review, commit text and test names say what the door does, not how it could have been passed by. What more there is to say goes to the track's session in the final message.

## Done when

- Paper: `.tmp/tadf2-verify-TADF2S17a.log` ends in `TADF2-EXIT 0` (made with the command of `TADF2-common.md`, section 3); the report has `Verify: exit 0` alone on its line, and the lines `For the screens:`, `Rule 14:`, `Red before:`, `Merge notes:`; `node autobuild/steps/tadf2-checks.mjs paper TADF2S17a <copy of the report>` says ok
- `door-2.test.ts` passes, was red before, and a planted fault (the rule taken out) is found
- `pnpm test packages/server/test/advertising` passes; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

- Every other finding of the door; the wires.
