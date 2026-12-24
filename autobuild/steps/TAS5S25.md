# TAS5S25 · The two notifications lead to one's own shares

## Outcome

Somebody told that a share did not go out presses the notification and is on the page of their own shares, where each address has its state. What
the notification says is true also when some of the mails were out already.

## Read

- the two kinds `screens.share.*` and `outputsLink` in `packages/server/src/notifications/kinds.ts`; their texts in `packages/server/src/notifications/locales/en.json`
- `packages/server/test/notifications/kinds.test.ts`; "stops at the next run when the rights change after two of four were sent" in `packages/server/test/share/send.test.ts`
- the route `/settings/shared` in `apps/client/src/router.tsx` (TAS5S19)

## Owns

- `packages/server/src/notifications/kinds.ts` (the two kinds and the comment above them), `packages/server/src/notifications/locales/en.json` (the keys `screens.share.*`), `packages/server/test/notifications/kinds.test.ts`

## Do not change

- Any other kind, `notify.ts`, `packages/server/src/share/**` (which kind is told when stays: `rights_changed` also after some mails), `apps`, the browser test (TAS5S20 ran on this address already).

## Interfaces

- `link: () => '/settings/shared'` on both kinds, in the form of `outputsLink`; the comment no longer says that they lead nowhere. The link names no share: the page lists them.
- `rights_changed`: the text said "the copy was not sent" also when two of four had it, and following it sent those two the copy again. Title and title without a record: "Your shared copy was not sent to everyone". Body: "What you may see changed after you shared it, so a mail that had not gone out yet was not sent. Share it again with those who do not have it." No address, title, number or reason, as today. `not_sent` keeps its texts.
- Line for `docs/DECISIONS.md`: "both notifications of a share lead to `/settings/shared`, and `rights_changed` speaks of the mails that had not gone out, because a copy can be stopped between two addresses."

## Done when

- `pnpm test packages/server/test/notifications/kinds.test.ts` passes: `describe('the kinds')`, at least 8 tests; the case of the two kinds asks for the link `/settings/shared` where it asked for none (the one thing that changes in it; its pattern for the body fits the new text and stays as it is), one case more: neither text of `rights_changed` claims that nobody got the copy.
- The report names the line of the route in `apps/client/src/router.tsx` the link leads to.
- `pnpm test packages/server/test/notifications packages/server/test/share` passes with no other case edited.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Notifications by e-mail or push for shares, a link to one share, the texts of the page.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S25: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
