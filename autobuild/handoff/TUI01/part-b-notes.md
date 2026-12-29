Part B, points collected while part A is built
1. One answer to SIGNIN_REQUIRED for every page, keeping what was typed (order 119)
2. Plain words for NETWORK_NOT_ALLOWED at sign-in (order 119)
3. Link from the sign-in policy page to /settings/network (order 119)
4. Screen /inbox?n=<id> for a member's notifications (orders 96, 104)
5. Keep <SignInNote /> in views/login.tsx; change app.tsx's start only once TUI19's is in main (order 121)
Facts: facts-account.md. Second-factor user is treated as signed in today (api.ts:313).
6. Record page header: label as title, breadcrumb, status badge (order 100 point 3), moved out of S05
7. Picking "me" from a list in the builder's filter
8. 24 px language switch in the phone header (order 183)
TO DO in part A: take plan-draft-3 in between S03 and S04 (all but S03 while its review runs); merge main before S07.

- Order 231 (find of TUI08, from chain A 24 Dec 04:35): staff shell header (apps/admin) has three controls under 44 px at phone width, and stands in a second <main>. Repair in part A only if a step touches the staff header, with a browser check; else name as open in the "ready" report and do it in part B. Must not delay part A.

- PART A, RIGHT AFTER STEP 4 (promised to chain A, orders 246/252): small step "shared dialog right to left". Repair exists (S03, dialog.tsx + ModalHost.tsx + switch.tsx). Wanted: ONE stand-alone commit based on origin/main (worktree in scratchpad), only those lines + browser test measuring the box at 390 and 1280, ar and en (LTR must stay 16,298,358,248 and 384,308,512,184); own builder + independent review; merge that commit into our branch (between steps, paused), push, send chain A the full id.

- TAS5 wishes (24 Dec 06:11, not urgent), PART B: (1) sign-in page keeps optional search value `shared`, only if a UUID; after sign-in by ANY method -> /shared/<id>, else / ; never a free address (built on /login by TAS5S18; keep it in the new sign-in page, incl. second factor and SSO). (2) settings menu entry /settings/shared (text sharing:own.title, feature assistant.share): only once that page and text are in main (TAS5 can add its own line with registerShellEntries).
- main is 6eb2b25d1 (24 Dec 06:11), has repairs 4: new chunk groups in the client's build, lint rule for unawaited promises everywhere. Re-measure the shell after merging main before S07.
