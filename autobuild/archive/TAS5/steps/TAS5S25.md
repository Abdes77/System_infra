# TAS5S25 · The two notifications lead to one's own shares

## Outcome

Somebody told that a share did not go out presses the notification and is on the page of their own shares, where each address has its state. What
the notification says is true also when some of the mails were out already.

## Read

- the two kinds `screens.share.*` and `outputsLink` in `packages/server/src/notifications/kinds.ts`; their texts in `packages/server/src/notifications/locales/en.json`
- `packages/server/test/notifications/kinds.test.ts`; "stops at the next run when the rights change after two of four were sent" in `packages/server/test/share/send.test.ts`
- the page `/settings/shared`: `apps/client/src/screens/settings.shared.tsx` (TAS5S28; the file name is the address, there is no line in `router.tsx`) and its entry in `packages/server/src/procedures/screens-shared.ts`

## Owns

- `packages/server/src/notifications/kinds.ts` (the two kinds and the comment above them), `packages/server/src/notifications/locales/en.json` (the keys `screens.share.*`), `packages/server/test/notifications/kinds.test.ts`; one new case in `packages/server/test/share/send.test.ts`

## Do not change

- Any other kind (the payment kinds came with main c235e15c7 and stand in the same files), `notify.ts`, `packages/server/src/share/**` (which kind is told when stays: `rights_changed` also after some mails), `apps`, the browser test (TAS5S20 ran on this address already).

## Interfaces

- `not_sent` is also what the sender is told when the account is not open (`account_not_open` in `share/send.ts`, main c235e15c7): the texts below are true of it, and the reason stays untold, as every other.
- `link: () => '/settings/shared'` on both kinds, in the form of `outputsLink`; the comment no longer says that they lead nowhere. The link names no share: the page lists them.
- `rights_changed`: the text said "the copy was not sent" also when two of four had it, and following it sent those two the copy again. Title and title without a record: "Your shared copy was not sent to everyone". Body: "Your rights or the set-up of the workspace changed after you shared it, so a mail that had not gone out yet was not sent. Share it again with those who do not have it." No address, title, number or reason, as today.
- `not_sent` is also sent when an address is `unconfirmed` (`sentCounts` counts it as not sent; that stays), and its texts said that the mail did not go out: somebody who then shares again mails it twice, which TAS5S26 exists to stop. Title and title without a record: "Not every mail of your share is confirmed". Body: "Some or all of the mails of something you shared did not go out, or we do not know whether they did. Look at each address before you share it again." Label: "Shares whose mails did not all go out for certain". The pattern of today for its body still fits.
- Why "or the set-up": `permissionsVersion` (`packages/server/src/context.ts`) also holds the version of the published set-up, so a label renamed between two mails stops a copy too. That is safe and stays; the text must not say that the sender lost a right when nobody took one away.
- Line for `docs/DECISIONS.md`: "both notifications of a share lead to `/settings/shared`, and `rights_changed` speaks of the mails that had not gone out, because a copy can be stopped between two addresses."; "`rights_changed` also comes when only the set-up of the workspace was published anew, because `permissionsVersion` holds its version: the texts say 'your rights or the set-up', and comparing the rights alone is not built."; "the notice `not_sent` says that mails did not go out or that nobody knows, because `unconfirmed` counts as not sent and a mail that may be out must not be shared again on our word."

## Done when

- `pnpm test packages/server/test/notifications/kinds.test.ts` passes: `describe('the kinds')`, at least 8 tests; the case of the two kinds asks for the link `/settings/shared` where it asked for none and for a body of the new words (`/rights or the set-up.*was not sent.*Share it again/` in place of `/may see changed.*was not sent.*Share it again/`); nothing else changes in it. One case more, which also asserts that the texts of `not_sent` do not claim of every missing mail that it was not sent: neither text of `rights_changed` claims that nobody got the copy.
- `packages/server/test/share/send.test.ts`: one case more in `describe('the send job')` (40 with it): a renamed label is published between asking and sending a copy: nothing is sent, the share is `rights_changed`, and the text the sender gets does not say that they lost a right.
- The report names the file of the page the link leads to (`apps/client/src/screens/settings.shared.tsx`).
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
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 90 to 100 minutes (93 after the merge of main c235e15c7): in the background with the time limit of the call at 7200000 ms (its default stops at 30 minutes), output in a file, and do not stop it before 115. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
