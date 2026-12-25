# TPO1S01 · review

One change, low severity. The move itself is faithful: I found no difference of behaviour for advertising.

Verify: not run, `pnpm test packages/server/test/connectors packages/server/test/advertising packages/server/test/isolation/advertising-transport.test.ts` (43 files, 2233 tests passed, after my change), `pnpm test packages/server/test/adapters/max-request-bytes.test.ts` (9 passed), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each exit 0). Nothing of `packages/egress`, `packages/db` or `packages/config` changed, and the builder's log `.tmp/verify-TPO1S01.log` ends `exit 0` on a tree whose checksums (`.tmp/tpo1s01.sha`) I checked against the files before I changed anything: all the same.

## Problem found

1. **Low, security (input of a neutral door).** `sendAsPage` in `packages/server/src/connectors/send/page.ts` makes the address of the token read from its argument `pageId`, and that request passes no `checkRequest` of any caller. Before the move its only caller was advertising, which checks `isPageId` in `isOwn`; now the function is a door for every later sender, and a `pageId` such as `me`, `<id>/accounts` or `<id>?fields=…` would have been read with the person's token. No token could reach an answer that way (only `access_token` of the answer is used, and an `id` that differs is refused), so it was no leak, but the read went to an address nobody had checked.
   - Changed: `sendAsPage` refuses a `pageId` that is not `isPageId` with `TypeError('<caller> request: no id of a Page')`, after the vendor check and before the fake, the token and any hook.
   - Nothing changes for advertising: `isOwn` answers `wrong_account` before. `moved.test.ts` still equals `moved-golden.json`.
   - Test: `packages/server/test/connectors/send/hooks.test.ts`, "takes the id of a Page alone: the address of the read is made from it" (13 strange ids; no token asked, no fake, no hook, nothing at the gate). It fails without the line (tried).
   - `docs/DECISIONS.md`: one line `TPO1S01 (review)` at the end, under the track's heading.

## What I checked and found right

- **The recording, made again by me.** `git archive 6e6cfd92e` into the scratch folder (no worktree, so that git's state stays the orchestrator's), `pnpm install --offline --frozen-lockfile`, only `moved.test.ts` added, `WRITE_GOLDEN=1 pnpm test packages/server/test/connectors/send/moved.test.ts`: 46 tests passed, and `cmp` with the committed `packages/server/test/connectors/send/moved-golden.json` says identical (SHA-256 `45fc2479417a8b3a864cd96dedfd45752dc063f12fb71dd062bcc01ce94a9e48`). Against the moved code the test passes with `toStrictEqual`. A missing file fails at the import (`read(FILE)` at the top), and the last test proves a changed, added, removed or moved header fails.
- **Old code against new, line by line** (`connected.ts`, `page.ts`, `pacing.ts`, `request.ts`, `secrets.ts`, `accounts.ts` at `6e6cfd92e` against `connectors/send/*` and the thin files): the order of checks, the order of the policy's members, the secrets and what counts as a value of the call (`seen`), the object's window (not for the repeat, not for the read of a Page's token), cost 1 for that read, the texts of errors and the keys of log lines are as before. Two differences, both named by the builder and both harmless: `takeSlot` for an unknown platform says `pacing: unknown vendor` (no door reaches it, no test pins it); `isPlainMetaRead` answers no for an address that cannot be decoded where the old helper threw `Unreadable` (not reachable: `named` has read the address before).
- **Can a token, an address or a vendor's text appear where it could not before?** No. A hook hears `kind`, `status` and `tokenSince` (a time) and nothing else; the two new log lines carry the vendor alone; what a hook threw is dropped; `bug` and `refuse` have fixed texts; `Exchange` (with `seen` and `since`) is not exported by the door; the answer of the token read never leaves `sendAsPage`.
- **Is every check asked before every attempt?** Yes: `tryOnce` takes the slot, asks the seal, then `beforeAttempt`, then the gate, for the first try, the repeat after a `401`, the read of a Page's token and the call of the Page alike. The features of a renewal are asked at the renewal (`features()` inside `refresh`). The caller's own check (`closedFor`) is asked once at the start, as before the move.
- **Done when**: 1 (above); 2 hooks, every case of the brief is in `hooks.test.ts` with the real gate and database; 3 the suites pass, and no file under the forbidden paths is in the diff; 4 same functions (`toBe`) and the scope both ways; 5 the scan: 13 plants in 7 places, the real tree clean; 6 features of the caller, less and more than the tenant's, and asked late.
- **Honest tests**: nothing mocked away that a test claims to prove; no existing test edited, skipped or loosened; `vitest.config.ts`, `tools/` and package files untouched.
- **State exists once**: `stopped` in `seal.ts`, the pace scope in `connectors/send/pacing.ts`, `runtime` and the fake's seam in advertising; old paths re-export.
- **Rule 7**: nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Frozen and forbidden files

Changed frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`): none.
Files the builder was not allowed to change (`packages/server/test/advertising`, `packages/server/test/isolation/advertising-transport.test.ts`, `packages/server/test/connectors/oauth-golden.json`, `packages/server/test/connectors/oauth-golden.test.ts`, `packages/server/src/advertising/transport/wire-types.ts`, `packages/db/migrations`, `packages/egress`): none changed by the builder, none by me. `connectors/oauth/**`, `connectors/registry.ts` and `connectors/index.ts` are unchanged too.

The diff of the step also holds `autobuild/handoff/TPO1/**` and `autobuild/state.json`; they came with the hand-over commit `037587f4f` and from the orchestrator, not from the builder's work, and I did not review or touch them.

## Lines for later steps

Open points: `Call.bodyPolicy` is spread into the gate's policy after `hosts`, `maxRedirects` and `timeoutMs`. Its type leaves only the body's size, so a caller that keeps to the type cannot change those three; a caller that passes a wider object could. TPO1S07b should build it as a literal with the one member, as advertising's `callOf` does.
Open points: `noteRate` of the door takes `key: null`, which stops a whole vendor for every sender (the builder's point). Advertising needs it; posting must not pass it, and no type prevents it.
Open points: `sendAsPage` now throws a `TypeError` for a `pageId` that is not `isPageId`. TPO1S07 still checks `isPageId` itself (its brief, "`isPageId` checked"), so that a strange id is its own refusal and not an error.
For Fable: the builder asked whether `lost` is right for `too_many_redirects` and for an error the gate has no code for. Yes: with `maxRedirects: 0` a redirect means the vendor answered, so the request arrived; an unknown error says nothing about it. A reservation of TPO1S11 must not be given back for either. The call itself still throws, as before the move.
For Fable: the seal is asked before `beforeAttempt`, as the brief orders, so a slow hook leaves a gap between the seal and the request. The hooks of TPO1S07 and TPO1S11 should each be one short database call; asking the seal a second time after the hook was not in the brief and I did not add it.
For Fable: `tokenSince` is null for our manager's credential and for a request without a token (DECISIONS). TPO1S09 must read null as "says nothing about the stored row", not as "older than the row".
For the live check: none
Plan changes needed: none beyond the builder's two, and the prepared briefs already hold the first (`autobuild/handoff/TPO1/replan/steps/TPO1S07b.md` names `max-request-bytes.test.ts`).
