# TAS3S06b · The page "Voice": the switch for keeping recordings, and one's own recordings

## Outcome

`/settings/voice`, one small page for every member of a workspace with `assistant.voice`. An administrator switches the keeping of voice recordings on or off and reads what that means. Everybody sees whether the workspace keeps recordings, the list of their own, and can remove one.
Until now both existed only as procedures. The owner's rule since 23 December 2026: a screen is built with its feature (`autobuild/RULES.md`, rule 16). Nothing here records or plays sound: the microphone is track TAS7's, playing a recording is not wanted.

## Read

- autobuild/SPEC.md: Q46.77; autobuild/reports/TAS3S05.md, "Deviations" (the key is `voice.keep_recordings`, module `assistant`)
- packages/api-contract/src/contract/voice.ts (`recordingList`, `recordingRemove`) and settings.ts (`get`, `set`); packages/server/src/voice/settings.ts
- apps/client/src/views/settings/navigation.tsx (a switch over `settings.module`: **the pattern**), staff-access.tsx (a list with "load more"), connections.tsx from its last `return (` (the dialog that asks before removing); apps/client/src/page-chunk.tsx; router.tsx and views/shell.tsx (every place that names `connections`)
- autobuild/designs/vanyre/mockups/NavSettingsV2.dc.html (settings card with switches), LeadsDesktop.dc.html (the plain table)
- apps/client/test/email-page.test.tsx up to line 150 (how a page is rendered with a stubbed API), page-data-chunks.test.tsx (`PAGES`, `ANSWERS`, `FEATURES`)
- e2e/README.md, e2e/helpers.ts, e2e/navigation.spec.ts, e2e/a11y/scan.ts; tools/e2e/reset.mjs; tools/dev/stack.mjs, the object `env`

## Owns

- apps/client/src/views/settings/voice.tsx, apps/client/test/voice-settings.test.tsx, e2e/a11y/voice.spec.ts
- one route in router.tsx, one entry in views/shell.tsx, one page in page-data-chunks.test.tsx; `assistant.voice.page` in en.json (then `pnpm i18n:test-language`); `'assistant'` in `NAMESPACES` of packages/i18n/src/init.ts
- the two features for the workspace `gallery` in tools/e2e/reset.mjs with its line in e2e/README.md; the two emptied variables in stack.mjs

## Do not change

- packages/ui, packages/blocks, packages/runtime/src/nav, autobuild/UI_DEFERRED.md, any procedure or right. The frame and the navigation are track TUI01's: this step adds **one** entry to the settings list and nothing else there.

## Interfaces

- **Where it hangs.** Look first whether `packages/server/src/shell/registry.ts` exists (TUI01 is in main). **No:** `voiceRoute` in router.tsx exactly as `connectionsRoute` (`pageChunk`, `gcTime: 0`, `loader`, `chunkPending('assistant', 'voice.page.loading')`, `NotFound` on the app host), and one entry `voice` in `userMenu` of shell.tsx before `device`, shown with the feature `assistant.voice` alone.
  **Yes:** no line in shell.tsx or router.tsx; `registerShellEntries({ key: 'voice', place: 'settings', labelKey: 'assistant:voice.page.menu', opens: { route: '/settings/voice' }, feature: 'assistant.voice', order: 98 })` in packages/server/src/procedures/voice.ts, and the page as a file of apps/client/src/screens/, as docs/HOWTO.md says there.
- **Who sees what.** Feature `assistant.voice` off: `NotFound`, no call. On: the recordings, for everybody. The card with the switch only with `settings.module` in `me.features` **and** `grants.customize`; without them no card, no hint of it and no call to `settings.module.get`.
  `me.support` set (staff signed in as this person): title and one sentence that recordings are only for the person themselves; no call, no switch.
- **Data** only through `api` of `../../api` and the app's `queryClient`, as the neighbour pages: `api.settings.module.get/set`, `api.voice.recordingList/recordingRemove`. `loadData(me, client)` reads what this person may see, side by side, with `loadFresh`; the page draws with it at once.
  Query keys `['settings-module', 'assistant']` and `['voice-recordings']`. No recording, id or language goes into the address, the page title, a log line or the device copy.
- **The switch:** `Card` with `Switch`; label and help are the setting's own `labelKey` and `helpKey` from the answer (they say 30 days, only the speaker, off after a restore), beneath them one sentence: switching off keeps no new recordings, the ones there stay until their last day unless their speaker removes them. It saves at once with `expectedVersion: tenantVersion`, then reads the setting and the list again (`keeping` follows).
  While it saves it is not `disabled` (that would drop the keyboard focus): `aria-busy`, and another press does nothing. `CONFLICT`: say that someone else changed it and show the newest. Any other error: "could not be saved", and the switch shows what is stored.
- **The recordings:** heading, one sentence from `keeping` (kept for 30 days, only you see and remove them, they cannot be played; or: this workspace keeps none), then the list, also when keeping is off and older ones are left. `Table` with three columns: when it was recorded, with length and language beneath it in muted text; its last day; "Remove". Dates, "65 sec" and the language's name come from `Intl` in the user's language; an unknown language code is shown as it is and never breaks the page. "Load more" while there is a `nextCursor`.
- **Removing** asks first, in the `Dialog` of the connections page, naming the time of the recording; it cannot be undone. Done: `role="status"` says so, the list is read again and the focus goes to the heading of the recordings (`tabIndex={-1}`), because the button is gone. `NOT_FOUND`: "is no longer there", same end. Any other error: "could not be removed", the row stays. While one is being removed its button does nothing more.
- **States**, each part for itself (a failed switch never hides the list, and the other way round): loading text; error with "Try again" (`refetch`); empty ("You have no kept recordings"); the refusals above.
- **Look:** the parts of `@erp/ui` and its tokens only, `max-w-4xl`, start/end classes, nothing sideways at 390 px (cells may wrap: `whitespace-normal`). Names of buttons in the table carry the time (`aria-label`), as on the connections page.
- **Texts** under `assistant:voice.page` (`menu`, `title`, `intro`, `loading`, `loadFailed`, …), plain words, in en.json and ar-XB.json; `common:close` and `common:cancel` are there already. Track TAS8 adds a top-level `assistant` too: keep one object.
- **The browser suite's workspace:** after the seed, reset.mjs merges `{"assistant.voice": true, "settings.module": true}` into the `features` of `platform.tenant_overrides` of `gallery` (`||`, so that nothing there is lost). So the journey never waits the 30 s a changed feature takes. No seed, no plan and no other workspace gets them.
- **stack.mjs:** `AZURE_SPEECH_KEY: ''` and `AZURE_SPEECH_REGION: ''` beside the emptied keys of Resend and Stripe: a local stack answers with the stand-in and never calls the vendor, whatever the shell holds.

## The one browser journey (e2e/a11y/voice.spec.ts, so `pnpm test:a11y` runs it too)

As `admin@gallery.test`: through the menu entry to the page; off and empty, `scanBoth`; focus on the switch, Space, saved, focus still there. `call(page, host, 'voice.transcribe', …)` twice with `beep.webm` (English) and `beep.ogg` (Swedish) of packages/server/test/voice/fixtures: both `kept: true`. Reload: two rows, `scanBoth`;
at 390 × 844 no sideways scroll of the page or the table, one `scan`. Remove one by keyboard alone (Enter, `scan` of the open dialog, Tab, Enter): one row left, the message, the focus on the heading. As `member@gallery.test` in a second context: no switch, an empty list, the sentence that this workspace keeps recordings.
`finally`: the admin's recordings removed, the setting reset. Expect about 30 s; **at most 60 s in the browser**. Over it: fewer scans of the same thing, never a longer limit.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Other tracks build beside this one: in shared files add lines, restructure nothing. Decisions are lines `- TAS3S06b: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md.

## Commands

`pg_ctlcluster 16 main start` first. While you work: `pnpm test apps/client/test/voice-settings.test.tsx`, then `pnpm test apps/client packages/i18n`; `node autobuild/steps/tas3-checks.mjs browser` (runs the journey alone and prints its seconds; its output is in .tmp/tas3/browser.log); once `pnpm test:e2e e2e/rtl.spec.ts e2e/modal.spec.ts e2e/support.spec.ts` (gallery with its two new features).
**Size:** `node autobuild/steps/tas3-checks.mjs shell 500` builds main's tree at the merge base and yours with the same tools and prints both: the whole track may add at most 500 bytes to the first load, and main's own growth does not count. Run it before you start and at the end, give both lines. Only the route and the entry may be in the first load: no import of voice.tsx but the dynamic one.
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Last, when every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect about 30 minutes; over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S06b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S06b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S06b.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code or a test, run it again.
A red test caused by an earlier step of this track or by the merge of main is repaired here and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test. The whole browser suite is not run here: GitHub's `e2e` on the pull request is its proof (board order 132).

## Done when

- `voice-settings.test.tsx`, the real catalog and a stubbed API: feature off and app without `settings.module` or `customize` (what is drawn **and** what is not called); a support session calls nothing; loading, error with "Try again" and empty, each for the switch and for the list alone
- the same file, the switch: on and off with the right `expectedVersion`, a second press while saving sends nothing, `CONFLICT` and another error show what is stored, the focus stays; `keeping` is read again
- the same file, the list: two pages with "Load more", order as answered, an unknown language code; removing asks first, "Cancel" sends nothing, success, `NOT_FOUND` and another error, where the focus is after each; no text of the page is missing in either catalog
- `pnpm test apps/client packages/i18n` passes, with the page `voice` in page-data-chunks.test.tsx (`refused`: `assistant.voice` off); its other cases unchanged
- `node autobuild/steps/tas3-checks.mjs browser` exits 0; the report has the line `Browser: <n> s`
- `node autobuild/steps/tas3-checks.mjs shell 500` exits 0; the report has its two lines, before and after
- `git diff --stat` shows nothing under "Do not change"; no server you started still runs
- the report has the line `Verify: exit 0 in <n> s`, and under `For the chain session:` which of the two ways "Where it hangs" was taken

## For the reviewer

You did not see the work. Use the page as each person in turn: member, administrator, administrator without `settings.module`, staff in a support session, a person who signs in after another in the same tab. Does anyone see a switch that will be refused, or a trace of someone else's recording? Then by keyboard only, and with a screen reader in mind: is every change said, is the focus ever lost?
Read the texts against the code: they may not promise more than it does (30 days, only the speaker, what a restore does, what switching off does). Look at the page at 390 px and right to left (a picture into .tmp with the journey). Is anything drawn that `@erp/ui` already has?
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S06b` as under "Commands" (about 30 minutes); the gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the repository already has is a MUST.

## Out of scope

- The microphone, sending and hearing (TAS7); playing or downloading a recording; the plan's limits in the staff app (TUI08); refusing the switch to staff on the server (TAS3S08); any new part of `@erp/ui`
