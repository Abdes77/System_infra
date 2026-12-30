# Another user in the moment the page is drawn: the reviews (30 December 2026)

By two agents that did not build it: the first started by chain D's chain session, the second (opus) by the track. This file is the builder's record of their reports.

**The fault.** Found by a chance red of `apps/client/test/shell-other-user.test.tsx` on pull request 312; older than 310 and 312. React attaches the listener of
`useSyncExternalStore` one task after the drawing. A second user who became known in that gap was drawn one task late (10 to 17 ms measured in the tests' DOM):
until then the page of the first stood there: a locked workspace's page, or in the runtime a text half written. It healed by itself.

**First review, of the first commit: sound, three small points, none blocks.** (1) After a Suspense hid and showed the tree, two listeners stayed and one change was drawn twice.
(2) The offline use of another user was not looked at in the gap. (3) `react-dom` was only a development dependency of `@erp/runtime`. All three taken in, with the tests asked for.

**Second review, of the second commit: approve, three low findings.** (1) The same gap when the offline use comes after the page (no way to it found in the product).
(2) and (3) Two lines of the hook that no test proved: each has a test now that is red without its line.

**Second review, of the two commits after it: approve, no findings.** One is the test file's: under load its first case paid for loading the whole client and ran over
its 5 s (10 of 72 runs), and its abandoned page misled a later case. The client is now loaded before the first case, and the new cases look only at their own page.
The other closed finding (1) too. That line was taken back afterwards by the builder: it drew the provider once more when a client of nobody got its first user, one step
earlier than before, and `packages/runtime/test/inbox/send-once.test.tsx` was red by it every time (48 of 48; main 0 of 48). The agent had not run that file. The source is
the one read in the second commit, so finding (1) stands: known, not repaired, and no way to it is known, because the product makes its clients with an owner.

**Said plainly.** Three cases are guards that are green without the repair too: the two of the unlocked shell and the one of another client of the same page. Their titles or comments say so.

Not checked by anyone: a real browser's painting, Safari and Firefox, a production build of React in this one moment.
