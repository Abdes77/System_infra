# Review of TWEMS01

Three small problems found and fixed. Nothing serious.

## Found and fixed

1. **Low, correctness** (`packages/inbox-widget-client/src/transport.ts`, `instant`). `expiresAt` and an item's `at` were accepted when `Date.parse` took them. V8 reads `"5"` and `"foo 1"` as dates in 2001, and other browsers may differ, so a broken member passed as an instant; TWEMS03 sorts the list by `at`. Now the ISO shape with an offset is required as well. Tests: three `expiresAt` cases and one `at` case under `transport-body:`.
2. **Low, input rule** (`packages/inbox-widget-client/src/input.ts`, `parseBaseUrl`). A tab or line break in the address was silently dropped by `URL` (`https://app\n.example.com` became `https://app.example.com`). Whitespace is now refused with the same `TypeError`. Three cases under `input-base-url:`.
3. **Low, record** (`THIRD_PARTY.md`). The row for Zod's e-mail pattern said "unchanged"; the copy leaves out the needless escapes of `-`. The row now says so.

## Checked, no change needed

- Input rules against `TWEM-wire.md` section 1. The e-mail check gave the same answer as the installed Zod 4.6.7 on 200,000 random strings (22,013 of them valid).
- Transport: every init member and header, no token in a URL, each outcome, the 15 s limit with the body included, caller's abort, timer and listener removed after each call, no unhandled rejection from a late answer.
- Store: key as D9, token only, broken values cleared, memory when the storage throws, no older token back after a failed write.
- Errors hold neither the token nor what the visitor typed.
- D1 to D12 in `docs/DECISIONS.md` equal the brief word for word. Both copied sources have their rows and head comments; Zod's notice is in the file.
- Scope: nothing of TWEMS02 to TWEMS04, no name of a TINB2 file, no frozen contract file changed.

## Noted, not changed

- The `no-dom:` test does not see a global `fetch` or `setTimeout` as the middle of a ternary (`a ? fetch : b`). No such code exists.
- As the builder's report says, TWEMS04 must pass wrappers for `fetch` and the timers: a browser's own functions fail when called as members, and every call would then read as `unreachable`.

## Commands run after the fixes, all exit 0

- `node autobuild/steps/twem-checks.mjs code TWEMS01` (141 tests in 4 files)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `pnpm install --frozen-lockfile`, `pnpm check:imports`, `pnpm check:licences`, `node tools/checks/egress-only.mjs`, `node tools/checks/layout.mjs`

No full `pnpm verify`, as `TWEM-verify.md` tells reviewers. The builder's record of the full run is from before these fixes.
