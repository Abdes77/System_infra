# TWEMS08a · Documents

## Outcome

Whoever builds the chat's screen, or changes its routes, finds in the documents how to use the client, what it cannot do and which test guards the contract.

**Group B.** The texts describe the client with TINB2's routes: how a widget channel is made, and its limits.

## Start from the work that exists

TWEMS08 wrote every document; only a check of the plan was wrong and is corrected (it counted the generated line `- Security: ...` of `docs/BUILD_REPORT.md`, which TWEMS06 had to rewrite, as another track's line removed). Its work is in `autobuild/failed/TWEMS08.patch`: `git apply --3way --exclude='autobuild/state.json' --exclude='autobuild/reports/*' autobuild/failed/TWEMS08.patch`. Then compare the texts with the rules below and the code, correct what is wrong, and do not write anything twice. Drop from them any statement that TWEMS08 is blocked. Add to `docs/DECISIONS.md`, in the track's section:
`- TWEMS08a: the track's own check autobuild/steps/twem-checks.mjs was wrong, not the text: it no longer counts the generated line "- Security: ..." of docs/BUILD_REPORT.md as a line of others removed, as long as exactly one stands there; "findings --report" in pnpm check still holds that line to the register.`

## Read

- autobuild/steps/TWEM-common.md and TWEM-wire.md; `grep "contract drift:" docs/DECISIONS.md` (it wins over the page); `grep "^- TWEMS01: D" docs/DECISIONS.md`
- packages/inbox-widget-client/src/{index,client,browser}.ts
- autobuild/reports/TWEMS05.md, TWEMS06.md, TWEMS07.md
- `grep -n "ads-wire-meta" docs/ARCHITECTURE.md` (the package table, the import rules of section 2); the last `## Final build, track` section of docs/BUILD_REPORT.md (its shape); the last table of autobuild/UI_DEFERRED.md
- how a widget channel is made, as TINB2 wrote it: docs/ARCHITECTURE.md, `### The website chat`, and `grep -n "inbox.widget\|kind \`widget\`" docs/ARCHITECTURE.md docs/RUNBOOK.md` (`inbox.channels.create`, kind `widget`, features `inbox.core` and `inbox.widget`; `inbox.widget.rotateKey` ends every session)
- `grep -n "packages/scheduling\|inbox-widget\|build/widget" THIRD_PARTY.md`

## Owns (added lines only)

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, THIRD_PARTY.md, autobuild/UI_DEFERRED.md, docs/DECISIONS.md

## Do not change

- packages, apps, tools, e2e, templates; what other tracks wrote

## Rules

- `docs/ARCHITECTURE.md`: a row in the package table; a line among the import rules (imports nothing; browser-safe; only tests of `packages/server` import it so far); a section
  `## Website chat client (track TWEM)`: parts, the state rules in short, D1 to D11, and that `client-contract.test.ts` guards the contract.
- `docs/HOWTO.md`, section `## Use the widget client`: make a widget channel (procedure and feature key as TINB2 documents them) with the site in its allowed origins; `pnpm build:widget`; `createClient`, `start` only when the visitor opens the chat (10 new sessions an hour per address),
  `profileTaken` (details typed after the chat was opened are **not** taken by a resumed session: show the form before `start`), `onMessages`, `setVisible` from the page's `visibilitychange` and `online`, `send`, `retry`, `discard`, `stop`, each error code; show `body` as text, never as HTML; the page must stand on another origin than the API. Then what to change when a contract test goes red: case, fake, client, in that order.
- Known limits, in both `docs/HOWTO.md` and the build report: repeats behind a stuck message (D6); after a conversation was closed, a reload shows only the new one; a message the server put aside stays `sent` and is never listed; no images to or from the visitor in this client (D11; a member's image is refused by the server); an e-mail address or phone number typed in is **unproven**, never a sign-in and never shown as verified; a session revoked before its first good call, as TWEMS06 left it (`Early revocation:` in its report); the assistant can stop answering for the day, without an error, when the website chats have used their half of the workspace's daily AI requests. The limits of 2,000 (text) and 80 (name) count code points, so the screen must not use the `maxlength` attribute or `value.length`, which count UTF-16 units and would stop an emoji text at half (say this in `docs/HOWTO.md`).
- `docs/BUILD_REPORT.md`, at its end, `## Final build, track TWEM`: requirement table Q37.150 to Q37.153, steps, commands and results, KW1 and KW2 with targets, deviations, not verified.
- `autobuild/UI_DEFERRED.md`, at its end (this brief allows that one row, in spite of builder rule 11): the row of `autobuild/SPEC.md`, "Screens for later", with upload named as still missing in the client (`uploadStart`, `fileId`), the route that serves the script, and the first check of that step, because this track saw no real browser: the built script on a **second origin** in a real browser: start, send, reply, expired token, `429`. The row's step is the screen's, not one of this plan (`autobuild/SPEC.md` has the wording).
- `THIRD_PARTY.md`: every file named under `Copied files:` in the reports has its row; add what is missing.

## Done when

- `node tools/verify.mjs --only check` exits 0
- the two new sections, the build report's section as the last one, the table row, and the `| TWEM |` row of `autobuild/UI_DEFERRED.md` exist
- `THIRD_PARTY.md` has rows for `packages/inbox-widget-client/src/client.ts` and `tools/build/widget.mjs`
- no line of another track was removed: `node autobuild/steps/twem-checks.mjs code TWEMS08a` exits 0 (it compares with what the track stands on, TINB2's commit until `main` contains it, so a reviewer may correct the builder's sentences; empty lines do not count)

## Out of scope

- A row in `docs/HUMAN_TODO.md`: the owner has nothing to do until the screen exists
