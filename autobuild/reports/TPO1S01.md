STATUS: DONE

# TPO1S01 · The one sender: move the neutral half

The neutral half of the advertising transport is in `packages/server/src/connectors/send/`: `outcome.ts`, `request.ts`, `secrets.ts`, `pacing.ts`, `seal.ts`, `token.ts`, `send.ts`, `page.ts`, `page-tokens.ts` and the door `index.ts`. `advertising/transport/{connected,page,pacing,request,secrets,accounts}.ts` keep their paths and exports and give the sender what is the platform's.

Attempt 1 left code, tests and recording, but no `index.ts` and no report. This attempt added `index.ts` (used by `connected.ts` and `page.ts`), its tests and a DECISIONS line, checked the recording against the old code, and ran the full verify again on the final tree.

Verify: exit 0

(`pnpm verify`, 3339 s, log `.tmp/verify-TPO1S01.log`: 2390 test files passed, 34 skipped; 100469 tests passed, 63 skipped. A checksum of this step's files taken before the run is the same after it.)

## Done when

1. **The recording and the code after the move do not differ.**
   - Base commit: `6e6cfd92e`. `git diff --stat 6e6cfd92e 037587f4f -- packages apps tools` is empty, so the present HEAD has the same old code.
   - Command: `WRITE_GOLDEN=1 pnpm test packages/server/test/connectors/send/moved.test.ts`
   - Made again in this attempt from `git archive 6e6cfd92e` in a scratch folder with only `moved.test.ts` added (`connectors/send/` did not exist there): 46 tests passed, and `cmp` with the file of this tree said identical. SHA-256 of both: `45fc2479417a8b3a864cd96dedfd45752dc063f12fb71dd062bcc01ce94a9e48`.
   - Against the moved code `moved.test.ts` passes (`toStrictEqual`). Its last test proves that a missing file, one changed header, one more, one less and another order fail.
   - The file is not committed yet: that is the orchestrator's.
2. **The hooks**: `hooks.test.ts` has each case of the brief: 401 then a refused renewal (one pair, 401); 401 then a repeat (two pairs); a refusal (nothing at the gate, `afterAttempt` not told, an invented reason word for word); a throw in `beforeAttempt` (`not_available`); a throw in `afterAttempt` (answer kept, one request); a Page call (two pairs); `tokenSince` after a renewal (the new row's).
3. **Advertising's and the connectors' suites pass unedited**: `pnpm test packages/server/test/connectors packages/server/test/advertising packages/server/test/isolation/advertising-transport.test.ts`: 43 files, 2232 tests passed. `git diff --stat HEAD` over `packages/server/test`, `packages/db`, `packages/egress`, `connectors/oauth`, `connectors/registry.ts`, `connectors/index.ts` and `wire-types.ts` is empty.
4. **State exists once**: `hooks.test.ts`, "what exists once": the functions of the old paths, the new files and the door are the same (`toBe`); a scope set by the old path holds for a slot of the new one, and back.
5. **The scan** (`importers.test.ts`): nothing in the real tree; 13 kinds of import planted in 7 places are all found, `posts/channels/store.ts`, a workflow step and a procedure among them.
6. **Features of the caller reach the renewal**: `hooks.test.ts`: a caller with less than the tenant is `feature_off`, one with more is renewed, and the list is asked when the renewal comes.

Also run alone: `node tools/verify.mjs --only typecheck` and `--only check`: ok. Lint is part of the full run: ok.

## Deviations:

- The larger request body is an argument (`bodyLimit`, `bodyPolicy`), because `test/adapters/max-request-bytes.test.ts` allows the name `maxRequestBytes` under `advertising/` only (DECISIONS).
- `takeSlot` for a platform that is not built still throws a `TypeError`, but its text is now `pacing: unknown vendor` instead of `pacing: unknown platform`. No door reaches it: `closedFor` answers `not_available` before.
- `isPlainMetaRead` answers no for an address that cannot be decoded, by itself; before, the shared helper of `accounts.ts` did the decoding.
- `accounts.ts`, `request.ts`, `secrets.ts` and `pacing.ts` of advertising import the matching file of `connectors/send/` and not the door.
- `exchange` and what makes the values of a call are not exported by the door.

Existing code (rule 14): no search; this is a move of platform-specific code.

Skipped: none

Open points: `noteRate` of the sender takes `key: null`, which stops a whole vendor. Advertising needs it; posting must never pass it (TPO1S07 says so), and no type prevents it.

For Fable: `AttemptOutcome` says `lost` for `too_many_redirects` and for an error the gate has no code for, although the call itself throws. Is that right for the reservation of TPO1S11?
For Fable: the seal is asked before `beforeAttempt`, as the brief orders. A slow hook leaves a gap between the seal and the request; posting's hook should be short.
For Fable: `sendAsPage` does not check `isPageId` itself; its caller does (`isOwn` in advertising).

For the live check: none

Plan changes needed: TPO1S07 (and TPO1S07b for uploads) wants bodies up to 6,291,456 bytes. The caller must name `maxRequestBytes` in `Call.bodyPolicy` and allow the size in `RequestRules.bodyLimit`, but `packages/server/test/adapters/max-request-bytes.test.ts` (`mayName`) refuses that name outside `advertising/` and `adapters/egress.ts`. The brief should list that test and allow `posts/transport.ts` and `posts/uploads.ts` in it, with a DECISIONS line.
Plan changes needed: TPO1S07 lists "the row for `posts/transport.ts` in the scan of TPO1S01": `importers.test.ts` already allows `posts/transport.ts` and `posts/uploads.ts`, so nothing is to be added.
