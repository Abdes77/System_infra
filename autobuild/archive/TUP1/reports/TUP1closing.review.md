# TUP1, the closing: independent review (1 January 2027)

**Verdict: ship, with the changes of this review in the working tree** (they are not committed). As the merge d8f2412856 stood, three test files of TUP1 were red and some of their cases proved nothing; no fault in rights, tenants or sign-in was found. What the wide run of the orchestrator says is not part of this verdict.

## Findings

| # | Severity | What | Done |
| --- | --- | --- | --- |
| C1 | MUST (red tests) | Bundle 23 brought the pages of TUI09 into the CRM template: the entry `nav_quotes`, the tab `activity` and a `timeline` in the details of a company. Five of the six cases of `packages/server/test/personal/layout-path.test.ts` were red and `apps/client/test/personal-answer.json` was old again. The product was right: the new things stand behind their nearest predecessor of the role's order, also behind a hidden one. | The four expected texts name the new things; the answer recorded again with its command (344 lines added, two changed: the type `interaction`, the entry, the tab, two timelines). No assertion removed. |
| C2 | MUST (red and blind tests) | The blocks are a chunk of their own since bundle 23. `apps/client/test/personal-layout.test.tsx` took the registry without `loadBlocks`, so it was empty: clients 8, 9, 12 and 14 were red, and clients 10, 11 and 13 ("nothing is read") could not fail for that reason. | A helper `filledRegistry()` waits for `loadBlocks`; client 8 names `Quotes`. Proved on a copy of `page-data.ts` without the second look at `me` and the answer: clients 10 to 13 red with the filled registry; with the empty one client 13 stayed green. |
| C3 | MUST (red test, untrue sentence) | `timeline` version 2 has the lists `related` and `add`; `packages/blocks/test/personal-lists.test.ts` said "Switches for what is shown": `registry 4` red. | The sentence names both and why they are no list a person arranges. |
| C4 | low (behaviour) | At a start from the device copy the code of the user's own order was asked for only after the definitions of the blocks had come (`loadStartCode` of `apps/client/src/device.ts`), though the first drawing waits for both: two loads one behind the other. Neither side had that alone. | `askForOwnOrder` asks for it at once. New case in `apps/client/test/device-preload.test.ts`, red before. |
| C5 | low (missing test) | No test took a row of `personal_users` that has only `name_later` through TUP1's ways. | `return 5` in `packages/server/test/personal/return.test.ts`. It was green at once: the code was right. |
| C6 | low (documents) | `docs/THREAT_MODEL.md` said that no proposal of the assistant holds a `personal.*` call and that the archive would hold it: both untrue since TAS1. `docs/ARCHITECTURE.md` knew no row of `personal_users` without a layer, and its list of what the archive leaves out lacked `ai_proposals`. `docs/HOWTO.md` said that a row whose input has a `commandId` is always `command`. | Put right, each in its place. |
| C7 | MUST (red check) | The uncommitted record line of 865dc494… named its review by the path in the archive. The check `frozen` takes only `autobuild/reports/<name>.review.md` (and then finds the file in the archive, as for TUP1S05), so `pnpm check` failed, and the merge line of 11a0ec3c… with it. | The path in the line put right; nothing else of the line changed. |

## Changed by this review, and the tests that cover it

The wide run may have read these before the change:

- `apps/client/src/device.ts` (the only product code): `apps/client/test/device-preload.test.ts`, `page-data-warm-start.test.tsx`, `main-host-kind.test.ts`.
- `apps/client/test/personal-answer.json`, `apps/client/test/personal-layout.test.tsx`, `packages/server/test/personal/layout-path.test.ts`, `packages/blocks/test/personal-lists.test.ts`, `packages/server/test/personal/return.test.ts`, `apps/client/test/device-preload.test.ts`: themselves.
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/DECISIONS.md` (the path in one line).

## 1. Commit f44e67927e

- Nothing loosened. `path 4` makes the same comparisons, now with a message. `WRITE_GOLDEN=1` makes that one run prove nothing about the file, as any recording does; no script of the repository sets it for a run.
- The ten new sentences agree with the settings (read in `packages/print/src/report/settings/`, `packages/print/src/blocks/settings/` and `print.button`). `report.list` is rightly named a finding for TUP2. The eleventh, of `timeline`, became untrue with the merge after it (C3).
- The entry in `logged.test.ts` is honest. `countLeaversAnew` writes through `commitChange`: one audit row `personal.changed` with the run's id as request and no name, and the event `personal.swept`. When nobody was noted it changes nothing and leaves nothing. Staff read that row; the company's own log hides it (`hiddenFromTenant`), as it hides the sweep's. A handle of its own is needed: `PhaseContext` has one on the snapshot only, and that of `excludedUsers` is local to it.
- The recorded answer holds no address, no name of a person and no record: the configuration of the template and made-up arrangements. True of the new recording too.

## 2. The two merges

Every line either side added to a file both touched is in the merged file, but for counts and hashes that were rightly computed anew and readings in `autobuild/kpi.json` (the later one stands). No key stands twice in the joined JSON files; no conflict mark is left.

- **`personal_users`.** Four statements write it: `markPersonal`, `countLeavingAnew`, `markNameLater`, and those of the sweep, of a reset and of forgetting. None of TUP1's touches `name_later`, and `markNameLater` touches no mark and not `gone_since`. It need not: whoever says "Later" is a member, and becoming one took the note off. A row with `name_later` alone is swept, noted, counted anew, forgotten after 30 days (`return 5`), in no archive, restored like the others; undo and both resets leave it.
- **Invitations.** `recordJoining` runs before the roles are given, so the new delegation rule cannot keep it from running: an inviter who no longer covers the roles leaves a member without roles and without the note. The ways in are still the two hooks of the library (invitation; added by the server, single sign-on, directory feed, new workspace) and the restore; bundle 23 adds none.
- **`personalSelf`.** The user of the session only; null for a preview, a support session, an API key and a portal visitor; the id in the input is compared and nothing more. `resetUser` still has one importer, behind `manageMembers` and `personalCaller`. The check `personal-tables` holds both lines.
- **The client.** The signed-in area waits for the configuration and the blocks, then the page for the layer's code; a missing chunk of blocks is the route's error page, a missing layer draws the role's app after 3 s at most, a missing name question is nothing. The name question goes by the page `/` leads to, which the layer does not change.
- **The assistant.** Order of answers, words and classes of TUP1 hold beside bundle 23's rules. A proposal for `personal.*` is out of the archive, and its audit row names the procedure, so the company's log hides it.

## 3. The contract line of 865dc494…

Frozen file: `docs/contracts/configuration.md` (this review did not change it). The line is true, computed from git. 77d2a7ec… is the track's side and a2a141cd… main's side of 7ab6069364 (the merge of 20ffb91152), 865dc494… its result. The track's change (one line of §5.14) is the same over the merge base, in 865dc494… and in 11a0ec3c…; main's change is the same over the merge base and from the track's side to 865dc494…; bundle 23's is the same from a2a141cd… to c0dc816d… and from 865dc494… to 11a0ec3c…. The line of c0dc816d… does name a2a141cd… as a parent. The form is that of 038846bd… and 07e8823b…, now also in the path of the review (C7).

**`personal.admin.reset` in `DOORS`** (`packages/server/test/procedures/delegation-doors.test.ts`, added by the orchestrator after the wide run, which was red there; judged by reading, not run by this review): `NOTHING` is right, since the input names a member alone, and the handler deletes that member's rows of `personal_layouts` and writes the mark and the note of `personal_users`, never a role, a unit or a group. Nobody's rights can grow by it: no access decision reads the layout, `config.resolved` answers the role's app with or without it, so what was hidden and shows again is what the member's role gave them all along and could be opened by its address before.

## The second merge of bundle 23

HEAD bc62137dab (ce1d2c72d3 and 7158ad2158, base 523eda7cf8), judged by reading alone: nothing was run, no code
and no test changed. Verdict: **ship**. One low finding, no fault in the product.

- **Lost, doubled, contradictory: one thing.** C8 (low, open): `autobuild/kpi.json` lines 6 and 12 keep this track's
  older readings of K1 (5,045 cases; 169 tables, 378 procedures, 85 jobs) and K2 (26,699), while the bundle had
  measured more on its newer tree (5,185 cases; 172, 394, 87; 28,214). Both say 0 failed; neither measured the
  joined tree. Repair: measure K1 and K2 again on the joined tree, or until then take the two `detail` lines of
  7158ad2158. Of every other file both sides touched, the lines each side added are there once; the JSON catalogs
  and lists have no key twice. The number of restore tables is 72: `personal_layouts` of this track and
  `intake_setup` of the bundle.
- **Sign-in.** Signing out now ends the sessions of one person in one browser (`signin_sign_out`, migration 1291:
  always the same `user_id`). The cookie that names the browser's sign-in is looked up among the sessions of the
  person who just signed in, so a foreign name joins nothing; a support session joins none. It deletes sessions
  and no membership, so it neither notes a leaver nor takes a note off.
- **The 30 days.** `recordJoining` is still called in `afterAddMember` and `afterAcceptInvitation`. The bundle adds no
  other way to become a member. `restore/access.ts`, `packages/db/src/personal.ts` and
  `packages/server/src/personal` are as they were before the merge; `restore/outside.ts` only gains two platform
  tables that a restore keeps.
- **Rights and tenants.** The three personal tables keep their entries in the table list, the export's exclusions and
  the grants of the client role. `/api/rpc/*` now takes `POST` alone, which is what the client sends for `personal.*`.
- **One person's order in the cache of the next: no way to it found.** The bundle changes one comment in
  `packages/runtime/src` and nothing in `page-data.ts` or `device.ts`; in `api.ts` it exports a function. The shell draws
  nothing before `me` is there. The runtime's client is made with its owner. The app's client is emptied in the tick
  in which `me` names somebody else, and a configuration held while nobody was known is dropped before `me` is
  kept (`readMe`). A sign-out in one workspace now also ends the session in another one's tab: that tab is refused
  at its next call and forgets what it held (`views/root.tsx`, `forgetSession`). Until that call it still shows
  the page of the person who signed out, as with every session that ends elsewhere. The new reminder of a
  cancelled subscription stands inside the part drawn anew for each user.

## The third merge of bundle 23

02be43f722 (c63b8ad799 and 0a6a9472f7, base 7158ad2158), judged by reading alone in its separate working copy: nothing
was run, nothing changed there. Verdict: **ship once C9 is repaired**. C10 is open and blocks nothing.

- **C9 (MUST, a red check and a wrong answer of the assistant).** The joined catalogues took the bundle's title of
  `personal.pages.get`, "Open a page of your own". That is the text of the merge base; TUP1S12 had changed it to "Show a
  page of your own" on purpose, and the bundle never touched it. A word of a title counts 5 in `findActions`, a word of
  `words` 3: "open a deal" and "open a company" now find the own page (5) before `records.get` (3). By reading, two cases
  of `packages/server/test/assistant/find.test.ts` must be red: `"open a deal" finds records.get before every row of the
  personal layer`, and `"show my pages" still finds personal.pages.get among every action` (45 titles hold "show"; this
  one no longer does and falls out of the ten). Repair, three lines: "Show a page of your own" in
  `packages/server/src/assistant/locales/en.json:320` and `packages/i18n/locales/en.json:9790`, and
  "⟦Šĥöŵ á þáĝé öƒ ýöüŕ öŵñ⟧" in `packages/i18n/locales/ar-XB.json:9790`. Change no test.
- **C10 (SHOULD, low, open).** `packages/runtime/src/render/RecordHead.tsx:46`: the head only follows what a block of the
  page reads (`useHeldRecord`, `RuntimeDataProvider.tsx:778`) and never asks. That is a decision of TUI01S20, made when
  nobody could hide that block. Now a user can: with the `detail` block hidden, nobody reads the record. The title then
  stays "Deal" and does not say which one, or shows a name and a status left in the cache from an earlier read. These
  stay as they were: the feed and the polling pass over a query that only a disabled reader follows
  (`data/feed.ts:202`). With the tab "Details" hidden or moved back, the loader still reads the record once, so the name
  is there, but it is not refreshed until that tab is opened. Nothing is shown that the role does not allow. Repair: in
  `RecordHead`, look for the record in `personalRoot(page)` too, without the slots of tabs that are no longer in
  `settings.tabs`, and let `useHeldRecord` ask when it is not there. The key is the block's, so nothing is asked twice.
  With a case for a hidden block and one for a hidden tab, and a line in `docs/DECISIONS.md` beside TUI01S20's.

1. **The head gets the company's `page`: right.** Which record a page is about is the company's word; by the arranged tree
   a user who moved a second `detail` block up would get another record's name as the title. The name and the status come
   from the configuration cut to the role and from the server's answer, so a field the role may not read is not there. A
   field the user only hid for themselves still stands in the head: that is their own order, not a right, and the title
   is no container one can arrange. The record's id is in the key and no earlier answer is kept, so no other
   record's name shows. While the layer's code loads, the whole content waits (`AppRuntime`), the head with it; if that code
   comes after the 3 seconds, the head stays in place and only the blocks are laid anew. No flicker from this join.
2. **The way back: right.** `listPageOf` reads the company's menu and `openable`. A list the user hid or moved in the menu
   still opens, so the link leads somewhere; hiding takes no right away. If they hid the list block on that page, the
   link leads to the page without it.
3. **Prefetch: right.** The blocks come from `rootOf`, so the module views too are read for drawn blocks only. Which page
   opens, its parameters and `loadRecordHead` go by the company's page. The blocks of a hidden tab are still read ahead,
   as TUP1S07 recorded.
4. **Own pages: not touched.** `/my/<id>` has its own title and draws through `AnswerScreen`, which names the reads it
   passes on one by one, so neither the new head nor the module views reach it. "Account security" stands in the user
   menu, which the layer does not arrange, and not in a support session.
5. **Lost, doubled, contradictory: only C9.** Compared key by key and line by line, the catalogues, the lists and the
   documents hold what each side added, once. The new view of the audit log (`views.audit.entries`) leaves out the rows of
   the personal layer by the same condition as `audit.list` (`hiddenFromTenant`). Of the code of the personal layer, the
   restore, `auth/instance.ts` and `packages/config/src` the merge changes nothing. `define.test.ts` has its
   record line. Not judged: the size of the first load, to which both sides added; only the build's report tells.

## Checked

- The files of C1 to C5 and `shell-personal.test.tsx` together, after the changes: 6 files, 67 passed.
- `card`, `action-confirm`, `own-name`, `caller`, `layout-attacks`, `personal-layer` (export) and `logged` tests: green on the merged tree, before the changes.
- `layout`, `matrix`, `admin-reset`, `load`, `forget`, `audit-quiet`, runtime `personal` and `code`, client `own-name` and `app-entry`, `personal-tables`, `personal-users-table`, `export-delete`: 13 files, 262 passed.
- `rules`, `find` and `run` of the assistant, `tenant-tables`, `exports`: green. `rules` again after the change of `return.test.ts`: green.
- `node tools/verify.mjs --only check`: ok in 171 s (before C7 it failed at `frozen`). `node tools/checks/frozen.mjs --reviewed`: ok. `tsc --noEmit` of apps/client, packages/server and packages/blocks: no errors. `biome check` of the changed code: nothing.
- Planted: one fault, in a copy of `page-data.ts` that is gone again (C2).

## Left

- For TUP2: whether a person may arrange the columns of `report.list`.
- For TAS6: a proposal for `personal.*` stays in the member's conversation for as long as that is kept, also where the 30 days after leaving are over.
- `autobuild/kpi.json` holds readings from before the merges (K1 and K2 count fewer cases than the joined code has); K6 was not measured on the joined tree, and C4 adds a few bytes to the first load.

## Not done

No whole `pnpm verify`, no build, no browser suite, no bundle report. Of bundle 23 only what meets TUP1 was read: its own parts (the delegation rule, sign-out, the assistant's turns) have their own reviews. The wide run's result was not seen.
