# TAS5S06 · The words of the mail, and who counts as a member

## Outcome

One mail for both kinds of share, and the two notices the sender can get: who shares, the title, the note as the sender's own words, and the link or the attached PDF.
The mail cannot be used to imitate us: nothing the sender typed can become a link of ours, a header, HTML, or a sentence that looks
like the app's. And one function that says whether an address belongs to a member of this workspace.

## Read

- `packages/server/src/emails/invitation.tsx`, `layout.tsx`, `text.ts`, `index.ts` lines 100 to 150 (`message`), and `packages/server/src/emails/locales/en.json` (its first and last groups)
- `packages/server/src/print/email.ts` lines 40 to 58 (`plainLine`), `packages/server/src/email/sender.ts` lines 78 to 92 (`cleanName`)
- `packages/server/src/auth/members.ts` lines 337 to 367 (`tenantMember`), `packages/server/src/auth/keys.ts` lines 57 to 64 (a user may be read by e-mail)
- `packages/server/test/auth/emails.test.ts` lines 1 to 60 (how mails are tested)
- `tools/checks/literal-text.mjs` lines 1 to 60 (templates hold no literal text; every key of the catalog is used)
- `docs/HOWTO.md` "How to add a notification kind" (line 879), `packages/server/src/notifications/kinds.ts` lines 218 to 243, `packages/server/src/notifications/locales/en.json` (last lines), `packages/server/test/notifications/kinds.test.ts` lines 23 to 62

## Owns

- `packages/server/src/emails/screen-share.tsx` (new), its lines in `emails/index.ts`, the group `sharedScreen` in `emails/locales/en.json`
- `packages/server/src/auth/members.ts` (`tenantMemberByEmail`) with its export beside `tenantMember` in `packages/server/src/auth/index.ts`
- the kinds `screens.share.rights_changed` and `screens.share.not_sent` in `packages/server/src/notifications/kinds.ts` with their texts in `notifications/locales/en.json`
- `packages/server/test/share/mail.test.ts`, `packages/server/test/share/member.test.ts` (new); additions to `packages/server/test/notifications/kinds.test.ts`

## Do not change

- The other mails and their texts, `packages/server/src/email/**`, `packages/server/src/adapters/**`.

## Interfaces

```ts
export interface ScreenShareEmailProps {
  kind: 'link' | 'copy'; sender: string; workspace: string; title: string; note: string | null;
  link: string | null;       // the address of the live screen; null for a copy
  external: boolean;         // the address belongs to nobody of this workspace
  missing: number;           // a copy: parts that are not in it
  lang: string; dir: 'ltr' | 'rtl';
}
export function screenShareMessage(to: string, props: ScreenShareEmailProps): Promise<EmailContent>;
/** The member of the tenant with this address, or null; the address in any case, never cached. Server code; no session. */
export function tenantMemberByEmail(tenantId: string, email: string, auth?: ClientAuth): Promise<MemberRow | null>;
```

- Texts (English, in the catalog; plain words): subject `{{sender}} shared "{{title}}" with you`; heading the title; who shares and in which workspace; for a link a button and the address below it, "It shows what you may see in the workspace"; for `external` with a link one more sentence: "Only people who can sign in to {{workspace}} can open it."; for a copy "The PDF shows what {{sender}} may export, as it was when the PDF was made." (always, in these words: a copy leaves out records its sender may see but not export, and the mail does not know whether there were any) and, when `missing` is above 0, "{{count}} parts of the screen are not in it."; last, "You get this mail because {{sender}} sent it to this address." No key without a use, no literal text in the template.
- **What the sender typed is data.** `title`, `sender` and `workspace` go through `plainLine` before any use (control characters, line and paragraph separators become a space); bidi control characters (U+202A to U+202E, U+2066 to U+2069) are removed from all four texts. React escapes the rest; no `dangerouslySetInnerHTML`. `catalogText` replaces once, so `{{link}}` typed into a title stays those letters: prove it.
- The note stands in a `<blockquote>` under the line "{{sender}} wrote:", one `Text` a line, so the plain text part has `> ` before each of its lines (`toPlainText` does that: checked) and no line of a note can pass for ours. No `<a>` is made of anything in title or note; the mail has exactly one kind of link target, `link`, or none for a copy. The address in a note is not refused and not changed: a signed-in, named person wrote it, as in a comment. Record this as a DECISIONS line.
- `tenantMemberByEmail`: `adapter.findOne` of `user` by the trimmed, lower-cased address, then the `member` row of **this** tenant as `tenantMember` does. A user of another tenant, an invited person who has not accepted, and an unknown address are all null. Only the send job calls it (TAS5S07r); say this in its comment.
- The two kinds: feature `assistant.share`, inbox on, e-mail and push off, no `link` until the page of own shares exists, each with title, title without a record, body and label. `rights_changed`: the copy was not sent, because what the sender may see changed since; share it again. `not_sent`: some or all mails of a share did not go out. No text names an address, a title or a reason.

## Done when

- `pnpm test packages/server/test/share/mail.test.ts` passes: `describe('the share mail')`, at least 14 tests: link to a member, link to an outsider, copy with 0 and with 2 missing parts (the sentence on what the sender may export in both, and in no link), no note, right to left, a language without a catalog; title and sender with `\r\nBcc: x@y.test`, U+2028 and U+202E give one clean subject line; `<img src=x onerror=1>`, `<a href="https://evil.test">` and `{{link}}` in title and note stay text; a note of 30 lines has `> ` on each in the text part; a note that repeats our sentence and a foreign address; the number and targets of all `href` in the HTML; 120 and 500 characters.
- `pnpm test packages/server/test/share/member.test.ts` passes: `describe('member or not')`, at least 6 tests (a member; another spelling; a member of another tenant only; an open invitation; removed a moment ago; an address with a blank).
- `pnpm test packages/server/test/notifications/kinds.test.ts` passes with a test for each of the two kinds; `pnpm test packages/server/test/auth/emails.test.ts packages/server/test/email` passes unedited; `pnpm check` passes.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Calling `notify`, sending, choosing a language (S07 passes the share's own).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). React Email and its plain-text writer are installed; use them. Nothing else is generic here. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S06: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 35 to 45 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
