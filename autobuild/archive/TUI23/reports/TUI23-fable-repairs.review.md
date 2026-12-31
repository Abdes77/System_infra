# TUI23: review of the repairs after the independent review

By an agent that did not see the work. Read at commit `303580103c`; my own changes lie in the working tree, not committed and not pushed. The builder's report was read after the change had been judged.

**All four repairs remove their cause. 0 MUST, 1 SHOULD, 2 small; all three repaired.** No frozen contract file changed. No command was refused.

## Found and repaired

### 1. SHOULD: a save still took away a role that another admin had just made and given

- Where: `apps/client/src/views/settings/portal/PersonDrawer.tsx` (what counts as "gone"), with `changeOf` and `storedAlready` of `person-form.ts`.
- What happened: the drawer takes every role id it does not find in the configuration it holds for a role that is gone, and a save leaves those out. A role made after the page read its configuration looks the same. So the merge kept the new role on screen, called "A role that no longer exists", and the next save took it away. When both admins had also ticked the same role, the drawer said "… was saved" and closed, without telling of the new role. Without any conflict (the list newer than the configuration) the role went silently too. The time for it is short: the shell reads the configuration again with its next poll.
- Older than the repair, but it breaks what the repair and PB-15 promise ("the others are as they are stored").
- Repair: a role of the stored person that the page does not know leads to one reading of the configuration before it is taken for gone, before a save and after a conflict. When it cannot be read after a conflict, the drawer says that the person could not be read, and nothing is taken. When it cannot be read before a save, nothing is sent and the drawer shows the sentence for that failure (read in the code, no test of its own). A customer who holds a role that is really gone costs one more reading at each save.
- Tests, `apps/client/test/portal-people.test.tsx`, all failed before: "keeps a role that another admin made and gave after this page read the roles", "takes no role away that was made after this page read the roles, without a conflict too", "says that the person could not be read when the roles could not be, and takes none", "does not count a role it does not know yet as nothing when it judges what was saved". The fake API of that file can now refuse or hold `config.resolved` like every other call.

### 2. Small: "Stored now" under roles that looked the same

- Where: the same drawer, the list of roles to tick.
- What happened: a role ticked in the drawer and deleted meanwhile left the list but stayed in the form. After a conflict "Stored now: …" stood under roles that looked like the stored ones, although the drawer says that it stands where something differs.
- Repair: such a role stays in the list as "A role that no longer exists", and can be unticked. It is still never sent.
- Test: "shows a role that was ticked here and is gone at a conflict, for it is what differs"; failed before.

### 3. Small, a missing test: that a sign-in still names its build

- The repair of the sign-out made the build's id something each call adds. With it taken out of the sign-in too, all 381 tests of `apps/portal/test` passed.
- Test: `apps/portal/test/signin.test.tsx`, "refuses both steps to a page of an old build, and offers the new one"; fails when the sign-in does not name its build. No code changed.

Documents: `docs/THREAT_MODEL.md` PB-15 and one line at the end of `docs/DECISIONS.md` say what finding 1 and 2 changed.

## Looked at, without a finding

- **Sign-out.** The server's build check lets a request without the header pass (`packages/server/src/middleware/build-check.ts`), and nothing else in the server, the portal's hosting files or its own server reads it. The header was no protection against another site's page: the origin check stands before the build check, and the JSON content type stays. A refusal for another reason is still told to the page. What the page asks next names its build, so the new version is still offered.
- **The tab for a file.** `openTab` empties the new tab in the press itself, before the address is asked for; the opener keeps its own. A refused storage throws inside the `try` and the file still opens; a blocked tab gives null and the sentence as before. The code runs in the member app and the portal alike (`createRecordFiles`). All other links to a new tab in `packages/blocks`, `packages/runtime` and `apps/portal` carry `noopener`.
- **`Attachments.tsx` of the inbox** opens its tab without emptying it. Member app only; its session storage holds a sign-up under way, a purchase under way and a closed notice, no secret. Left, as the builder did; `openTab` would fit there.
- **Roles.** What is stored, plus ticked, minus unticked, is right also for a second conflict, for a role that both gave or both took, and for a lost answer: the same set counts as saved, another set is told. New and harmless: after a conflict nothing may differ any more; "Save" then closes the drawer and sends nothing.
- **The link's path.** `decodeURI` and the installed router (router-core 1.172.0) differ in how they treat what cannot be decoded, `%25`, `%5C` and control characters, but never for an address that is the link's page. Besides the builder's 34 addresses, 4,000 made up at random from 31 pieces (slashes, codes, broken codes, dots, backslashes) were put to the app's own router and to the module: no difference, in either direction. So no fragment of another page is eaten, `#email=` included. The test was taken out again; how many of the 4,000 were the link's page was not printed.
- **The tests of the repair.** With each repair taken out, its tests fail (16 cases in 6 files, three of them my own). They drive the real modules; only the tab is made up, which the first review proved in Chromium.
- **The documents.** What `docs/THREAT_MODEL.md` and `docs/DECISIONS.md` say of the four repairs is true. The four repaired files are not in main, and neither document tells how a fault that is open in main can be used.

## Not repaired, for the track session

- One remark on a sentence of `autobuild/reports/TUI23-fable.review.md` was given to the track session; the sentence was changed before the push.

## What was run

- `pnpm test` on `apps/portal/test`, `portal-people.test.tsx`, `portal-settings.test.tsx`, `packages/runtime/test/files.test.tsx`, `packages/runtime/test/data/storage.test.tsx` and `packages/blocks/test/inboxConversation`, at the end: 28 files, 638 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each, after the last change of code.
- `pnpm bundle:report`: exit 0. `node autobuild/steps/TUI23S-gate.mjs client`: 341.67 kB of 342.16 kB.

## Not done

- No browser suite, no server, no whole verify, as ordered. That a real tab's copy is emptied was not tried again in a browser, and in no browser but Chromium by the first review.
- That a sign-out without the header passes a raised least build was read in the server's code, not run against it.
- Whether the member app's own sign-out has the class of the first finding: not read.
