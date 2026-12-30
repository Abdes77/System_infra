# TUI01, part B: how the steps fit together

Every builder and reviewer of TUI01S10 to TUI01S23 reads this file and its own brief. (There is no S16: it was joined into S15 and S17. S11 has two halves, S11 and S11b; the offline queue of S14 is S14b.) Sections 1 to 5 are the shared pieces, 6 the browser
suites, 7 the working rules. Facts about the server: `autobuild/handoff/TUI01/facts-account.md`. The code wins over both.

## 1. Two kinds of address

A **workspace** (`acme.ws.localhost`) and the **platform address** (`app.<APP_DOMAIN>`, `isAppHost()`) have separate sessions.

| Method | Workspace | Platform address |
| --- | --- | --- |
| `email-code`, `password`, second factor | typed here | typed here |
| `passkey`, `google`, `microsoft` | a link to the platform's `/login?workspace=<host>&method=<m>&next=<path>&again=1` | works here |

After a sign-in on the platform with `workspace`, `tenants.handoff({ tenantId, host, next })` gives the address that opens the workspace
(`redeemUrl` of `src/host.ts`).

**A session on the platform outlives a sign-out of the workspace, and may be somebody else's.** So nobody enters a workspace through it without being asked who they are:

- every link of a workspace to a platform method carries `again=1`, so the person signs in there;
- the return from Google or Microsoft, and from a finished sign-in, goes straight to the hand-off. For Google and Microsoft the page knows it by a one-time mark in `sessionStorage` (S13), never by the address. The mark proves only that somebody left, so it also holds the id of the session that was there when they left (`session.id` of `get-session`, never the token) or "none", and it is good for 5 minutes **(default)**.
  Straight on only when the session that is there now has **another** id; otherwise the mark goes and the page asks as for any other arrival;
- any other arrival with `workspace` and a session shows "Continue as <address>" and "Somebody else" (which signs that session out and shows the page);
- `/account` shows whose account it is, with "Not you? Sign out".

`platformLink(method)` (`src/after-sign-in.ts`, S11b) is the only place that builds such a link: `next` is `/shared/<id>` when `shared` is given, else the kept path (section 2), else the search's `next`; `remember=1` when "Stay signed in" is ticked.

**In the installed app** (`display-mode: standalone`) typed methods come first. A link to the platform stays in the same window and says before the press that it leaves the app; nothing waits there for another tab, because app and browser do not always share cookies.

## 2. Address of the sign-in pages (`src/next-path.ts`, S11b)

`/login`, `/login/password` (S12) and `/login/second-factor` share one validated search, `SigninSearch`, and pass it on to each other:

| Key | Taken when | Meaning |
| --- | --- | --- |
| `next` | `safeNext` takes it | where to go on this address, or in the workspace when `workspace` is given |
| `shared` | a UUID, workspace only | goes to `/shared/<id>`; wins over `next`; never a free address (TAS5) |
| `workspace` | host name of at most 253 characters, platform only | after signing in, open this workspace |
| `method` | one of `passkey`, `google`, `microsoft`, platform only | start or offer this one first |
| `again` | `1` | show the page although a session exists (a fresh sign-in is wanted) |
| `remember` | `1`, platform only | "Stay signed in" was ticked on the workspace's page |
| `setup` | `1`, second-factor page only | a full session sets an authenticator up of its own free will (built in S11b, used by S15 too) |
| `error` | `[A-Za-z0-9_]{1,64}` | why a Google or Microsoft sign-in was refused; the page is shown whatever session exists; when the page takes `error` out of the address, it puts `again=1` in with the same replacement, else the route would lead on (S13) |

A refused value is named with `undefined`, as `nextSearch` does today, so that the raw one cannot come through.

**A page asked for without a session** goes to `/login`, the address without `next`: `e2e/signin.spec.ts` asserts it and stays unchanged. S11b keeps the
wanted path in the history entry (`state: { signinNext }`, like `SecondFactorMarker`); it goes through `safeNext` when it is read. Two cases look alike and are not:

- this document never had a confirmed session (first load, expired cookie, a start from the copy on the device): the path is **kept**, also when the first refusal comes through the listener `unauthenticated` in `views/root.tsx` and not through the route guard;
- a session this document had confirmed ended here, or the person signed out: **nothing** is kept, because the next person need not be the same.

`goOnAfterSignIn(router, search)` (`src/after-sign-in.ts`, S11b) is the one way on after a finished sign-in: `forgetSession()`,
`announceSession` (S10), then the workspace through the hand-off, or the path, or `/`. `openWorkspace` in the same file is used by the picker too.

**A workspace the options route does not know** (`workspace: null`: unknown or closed): the person signs in as usual, reaches the picker and reads that this address was not found. When it is known, the platform's page offers first what is in both lists, `methods` and `workspaceMethods`.

**A refused hand-off** (`SIGNIN_REQUIRED`):

- `second-factor`: that workspace's own `/login`, or, where the workspace takes no typed method, `/login/second-factor?setup=1` on the platform with the same search;
- `policy`, and a method of this sign-in is among the accepted ones (`signin.devices`, the entry `current`): the sign-in is too old. "Sign in again to open <workspace>", same method;
- `policy` otherwise: "<workspace> accepts: ...", with those methods as buttons that carry `again=1`; where `passkey` is accepted, also "Add a passkey", which leads to `/account?workspace=<host>&next=<path>` and from there on through the hand-off (S15).

## 3. The sign-in form (`src/views/sign-in-form.tsx`, S11)

`SignInForm({ options, fixedEmail?, onSession, onChallenge, startWith? })`, used by `/login`, `/accept-invitation` and the dialog of section 4. It reads
nothing itself: `options` is the answer of `GET /api/signin/options` (`src/signin-options.ts`: `readOptions(workspace?)`, never cached).

- **First view: email and "Send code"**, exactly today's labels (`Email`, `Send code`, `Code`, `Sign in`): the helper `signInOnPage` must keep working on every address.
- With `password` offered: a quiet button "Use a password" leads to the view email, password, "Sign in", "Forgotten or no password yet?", "Send code instead" (S12). The view
  used last is kept on the device (`localStorage` key `erp.signin`: `{ remember, method }`, nothing else).
- With `passkey`, `google`, `microsoft` offered: under a divider, one button each (S13). Until its step is built a method has no button.
- "Stay signed in": only when `options.remember`; unticked at first, the choice kept on the device; sent as the header `x-erp-remember: 1`.
- `auth:securedBy` with `options.platformDomain` under the card, only when more than the emailed code is offered.
- Without an answer of the options route: the emailed code alone, as today; the page never stays empty.
- `/login`'s look is the mock-up `SignIn`: logo and name side by side above the card (48 by 40 px, 34 px bold), card title "Sign in", "Use another email" as a full-width quiet button.
  On a workspace its own logo and name stand there; the name is visible text once (e2e/signin.spec.ts, e2e/rtl.spec.ts).
- The place for a note of another track (`<SignInNote />` of TUI19) is directly under the card, above `auth:securedBy`; the code has a comment there, no component.

**Answers.** `signInWithCode` and `signInWithPassword` resolve to `'session'`, `'challenge'` or a refusal, read from status and `code`, never from the server's text:

| Refusal | Answer of the server | Text says |
| --- | --- | --- |
| `refused` | 400 or 401, any code not named here | the code, or address and password, was not accepted: one text for every cause |
| `network` | 403 `NETWORK_NOT_ALLOWED` | this network is not allowed by the workspace; try from the company's network or ask its administrator |
| `method` | 403 `method_not_allowed`, 401 `method_switched_off`, 404 | this way of signing in is not accepted here any more; the options are read again |
| `sso` | 403 `sso_required` | the workspace signs its people in through the company |
| `again` | 403 `policy_changed`, `sign_in_again` | the rules changed meanwhile: start again |
| `wait` | 429 | too many tries, wait a moment |
| `lost` | no answer, 5xx | no connection; what was typed stays |

`NETWORK_NOT_ALLOWED`, `sso_required` and the others above come only after the first factor was proven, so saying them tells a stranger nothing. **Everything
before that is one text and one behaviour**: sending a code, asking for a reset code and a wrong password look the same for a known, an unknown and a locked address, also in timing
that the page adds and in the number of requests it sends.

## 4. Signing in again (S14)

`SIGNIN_REQUIRED` with reason `fresh` raises the app event `signin-again` in the interceptor of `src/api.ts`. `Root` answers with a dialog over the page, loaded when it is first needed.
No navigation, no `forgetSession`: the page behind keeps what was typed. The address is that of the person signed in and cannot be changed. An authenticator's code
is asked for in the same dialog (`verify` of `login-second-factor-calls.ts`). Afterwards `me` is read anew; is it another person, the owner rule empties the page. The
refused change is not sent again by itself: a toast says "You are signed in. Save again."
`signInAgain(): Promise<boolean>` opens the same dialog for calls outside the API client (`/api/auth/*` on the account page).

**Between the two factors there is no session**: the library ends the browser's cookie after the first factor of a person with an authenticator and gives a challenge only. While the dialog waits for the code, `UNAUTHENTICATED` raises no
event, wipes nothing on the device and leads nowhere, and polls, the feed, the reading on focus and the listener of section 5 rest. They run again once the dialog is done. **The cookie belongs to all tabs of the address, so all of them rest**: section 5, "a second factor is being entered". Closing it at that point asks: "You are signed out at the moment. Enter the code, or leave this page. What you typed here is then lost."

**On the platform address** (`/account`) there is no `me`. Address and person come from `platformOwner()`. The dialog is done when `signin.account` answers `fresh` for the same person (or `signin.devices` shows a newer entry `current`); another person empties the page by the owner rule of section 5.
Typed methods and the passkey are offered in place; Google and Microsoft are not, because leaving for them loses the page. `platformOwner()`'s answer "none" rests between the factors like everything else, for a message as well as for the focus; otherwise it would take the dialog and the page away.

**A support session** (`me.support`) gets no dialog: it would show the member's address and send that member a code. It reads "Open the workspace again from the staff console."

**A second factor newly required** ends every session that has none, so an open page gets `UNAUTHENTICATED`, not `SIGNIN_REQUIRED`: `/login`, the set-up, the start page. That is the real way; unsent text is lost, and S17's question before saving says so.
`SIGNIN_REQUIRED` with `second-factor` reaches an open page only when another tab of the browser made a session that is good for the set-up alone (row 274 of autobuild/UI_DEFERRED.md).

## 5. Between the tabs (S10)

`src/session-signal.ts`: `announceSession(user?: string | null)` and `onSession(listener)`, a `BroadcastChannel('erp.session')` of the address. The message is the user's id, `null` after a sign-out, or nothing when the sender does not know who it is; never an address, a name or a
secret. **A message is never believed**: a tab that knows another user, or none, asks the server; a tab whose user is the same asks nothing. A document announces when it learns who is signed in, once per person, so sign-ins by redirect count too; a finished typed
sign-in announces from `src/api.ts`, in one place; a sign-out does. Without `BroadcastChannel` the focus of the window does it.

**On the platform address there is no `me`**, and `tenants.mine` names nobody, so the owner rule of the runtime does not hold there. `platformOwner()` (S10, same file) reads `GET /api/auth/get-session` and keeps the user's id and address, nothing else of the answer. It is read with the first page that needs a session, on a message and on
focus. (S13's mark takes one more value from the same answer, `session.id`, and nothing else does.) Another id, or none: the whole query client is emptied and everything below `Root` is drawn anew, in one tick. So the picker and `/account` never stay on screen for the next person.

**"A second factor is being entered"** (S14) is a second kind of message, without user, address or method. The dialog of section 4 sends it just **before** the first factor goes out, because the cookie ends with the server's answer; a sign-in page with `again=1` does the same. A tab that hears it and has a person rests as the sender does.
A second message ends the rest: signed in, refused, given up, or the sender's page left (`pagehide`). Without it the rest ends after 10 minutes, the life of the server's challenge. Then the tab reads `me` (platform: the owner) **once, and the answer decides**: the same person changes nothing, another one goes through the owner rule, nobody goes the way of an ended session, with its wipe.
A press in a resting tab that is answered `UNAUTHENTICATED` says "You are signing in again in another tab. Finish there, then try again." and loses nothing. The message only ever delays a reading; it lets nobody in, and a resting tab gets no new data.

A tab on `/login`, `/login/password` or in a second factor does nothing when somebody signs in elsewhere **(default)**: somebody else may be about to sign in there.

## 6. The browser suites

- **`pnpm test:second-factor`** (`playwright.second-factor.config.ts`, `e2e/second-factor/`) is the suite of signing in: a stack of its own with `SIGNIN_METHODS`, a job of its own in GitHub's CI. New specs of S11 to S19 go there: `signin`, `arrival`, `password`,
  `passkey`, `social`, `again`, `account`, `devices`, `policy`, `staff`, `notifications`, `harden` (`.spec.ts`), scans into its `a11y.spec.ts`. The folder keeps its name, because checks name it. Each test makes its own person (`people.ts`). Everything together at most 420 s. Since S14c the files run side by side: its report says what a new spec must keep to.
  At its start only globex has rules of its own. S11 gives acme the rules `email-code` and `password`, second factor optional, "Stay signed in" 30 days, and S13 the other methods, all before the web server starts.
- **`pnpm test:e2e`** stays the release configuration without `SIGNIN_METHODS`. Its last two readings are 2,291.6 s and 2,136.9 s of 2,400, so plan with 108 s left, for all tracks. Part B may add 40 s: S10 at most 30, S20 at most 10, every other step none. A spec that needs a
  method of signing in belongs in the suite above. Write the seconds of each spec you changed, before and after, into the report.
- No suite is added to `tools/accept/suites.json` (order 730). `e2e/signin.spec.ts` is protected in every step.

## 7. Working rules for every step

- `pg_ctlcluster 16 main start` first; tests need the database.
- **Do NOT run `pnpm verify`, neither as builder nor as reviewer.** The commands under "Done when" replace it; this narrows rule 7 for builders and rules 4 and 5 for reviewers in autobuild/RULES.md, and the words "keep `pnpm verify` passing" of the prompt.
- **The narrow command first, the full one after.** `node autobuild/steps/tui01-checks.mjs light` runs typecheck, lint and check side by side. Unit tests run alone: beside the other three some of them miss their own limit of 5 s. Never two database test runs at once. A browser suite,
  `bundle:report` and `kpi:*` have the machine alone (4 CPUs). Stop every server you started, by its process id.
- **Verify groups.** One full run proves up to four steps. The track session makes it, on the reviewed tree, and a script records it; nobody types a result.

  | Group | Steps | Full run after the review of |
  | --- | --- | --- |
  | 1 | S10, S11, S11b, S12 | S12 |
  | 2, 3 | S13, S14, S14b, S14c, S15, S17, S17b, S18, S19, S20 | S20 |
    | 4 | S21 | S21 (S22 uses this run while the code is the same) |
  | 5 | S22, S23 | S23 |

  A step in the middle has the line `Verify: by <last step>` in its report, the last one of a group `Verify: after review`.

  *Groups 2 and 3 are one since 30 December 2026* (orders 159 and 1123 of the board: reviewed steps may share one whole run on the commit that holds them all). Two whole runs of S13 to S15 (147,214 and 154,457 passed) were red only by time, in five test files of other tracks, each green alone
  (`autobuild/handoff/TUI01/group2-first-run.md`). Before the run of S20: merge main, with its review. S21's gate asks for the green run as before.

  *This group may be proven on GitHub* (order 1031 of the board, 29 December 2026; the last section of `autobuild/handoff/START_29DEC.md` on `claude/final-build` has its limits): S15 and S20 close without `full-ok`, their gate pushes the code, the track's draft pull request runs every job on it, and when all are green
  the track session records it with `node autobuild/steps/tui01-checks.mjs github <step>`. A red job is repaired (the step's own commit after it), pushed and run again. `group-ok` asks for the record as before, so no step of a later group passes its gate without it. Group 4 stays local, because S22 compares its test record.

  *For the track session, a local full run.* When the review of the last step of a group has written its report, and before `ab.mjs gate`: `node autobuild/steps/tui01-checks.mjs full <step>`, alone on the machine, in the background. It writes `.tmp/<step>-full.json` (exit code, seconds, counts, a hash of all code
  as it stands, new files included), `.tmp/<step>-full.log` and `.tmp/<step>-vitest.json`. The gate of the review asks `full-ok <step> after-review`: exit 0 and the same code now as then. The gate of the build does not ask; the script reads the phase from autobuild/state.json, so a review report left over from
  an earlier attempt does not count, and only without that file does it go by the review report's presence.
  - Red only in files the group does not touch, and each of them green alone: note it in the review report of the step, run `full` once more (earlier runs stay in the record). Red twice: ask the keeper.
  - Any other red: run the gate; it fails, and the reviewer's next try repairs it, wherever in the group the cause is. Then `full` again: the code changed, so the old record no longer counts. The same after a build retry.
  - **The last step of a group is blocked or skipped, or its review was dropped** (`review: "dropped"` in autobuild/state.json: after three failed review gates `ab.mjs` closes the step as done, whatever the full run said): the group has no proof. Before the next group starts, run `full` for the group's last finished step on the tree as it is and repair until it is green, each repair a commit, or replan
    a small closing step. S21, S22 and S23 are then replanned with the steps that exist.
  - **Before `ab.mjs next` starts a new group**: `node autobuild/steps/tui01-checks.mjs group-ok <last step of the group before>`. It wants a green record of the group's last finished step whose code is that of a commit from that step's last one on. S13, S17, S18, S20 and S21 ask it again in their gates, so a missing proof cannot pass; a red one there is yours to repair, not the builder's.
    `full` keeps a copy of the record in autobuild/handoff/TUI01/`<step>`-full.json for the day `.tmp` is lost; commit it with the gate.
  - **Your duty before `ab.mjs finish`, because no step comes after S23**: `node autobuild/steps/tui01-checks.mjs group-ok TUI01S23` must exit 0. When S23's review was dropped or S23 is blocked, run `full` as above, repair, and only then finish.
- **First load.** At most 350 kB, and each step has a budget. It was 347.96 kB before part B; since the texts of the feature keys left the shell it is 344.46 kB (29 December 2026, after S10, with main 5067f0a71), so 5.5 kB are left. S11 adds nothing (the sign-in page becomes a late chunk, which pays for the form), and S11 to S21 together add at most 2.9 kB:

  | S10 | S11 | S11b | S12 | S13 | S14 | S14b | S15 | S17 | S18 | S19 | S20 | S21 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 0.4 | 0 | 0.4 | 0.2 | 0.2 | 0.4 | 0.2 | 0.3 | 0.2 | 0.1 | 0.2 | 0.5 | 0.2 |

  The report has the line `Shell: <before> -> <after> kB` of `pnpm bundle:report`; a reviewer who changed code writes the line anew in the review. The check `shell <step>` compares "after" with the build, and takes "before" from the last step that autobuild/state.json calls done (its review's line only when that review was not dropped), not from yours: the report of a blocked step counts for nothing.
  *For the track session*: after each merge of main, each repair outside a step and each step finished by rescue children, run `node autobuild/steps/tui01-checks.mjs shell-now` and commit autobuild/handoff/TUI01/shell-now.json. It builds, reads and records the first load, and the next step's "before" is that reading, so nobody pays for main's growth. Is less than the sum of the budgets still to come left under 350 kB, replan the budgets.
  What is needed on one screen only is loaded with it. A step that cannot keep its budget says so as `STATUS: BLOCKED` with the numbers; the track session may move budget from one step to another, never raise the sum past what is left.
- **Screens**: the report has the line `NOT FROM BLOCKS: <screen>: <reason>` for a hand-coded page (rule 17); each brief names the reason. The parts are those of `@erp/ui`; nothing new is invented for one screen.
- Text goes into `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`. Logical directions only. Colours from tokens. Plain words for the person who reads it: no code name, no "session", "policy" or "TOTP" on a screen.
- **Forms** (order 330), proven by a test: (1) opened and saved untouched, it sends what the server would do by itself; (2) an untouched edit changes nothing; (3) a member the form does not show is sent back as it was read, never left out.
- A typed code, password, secret or backup code lives in its field or in the component's state only: never in an address, a history entry, storage, a query cache, a message between tabs, the console or an error.
- A changed test asserts the new behaviour as strictly, in the same place; list each changed title as `file`, `from`, `to`. No `URL.canParse` (order 679).
- Each choice this file or the brief leaves open is one line at the end of `docs/DECISIONS.md`, beginning with the step id. So is each default the brief marks **(default)**.
- The repository is public: no file describes how to use a fault that is not repaired yet. Report such a fault by area and severity, the details to the orchestrator only.

**Reviewers** (order 231): run the step's tests and try to break them; follow each new function to all its callers; write a line `Ran: <commands>` and list the files read. A review that ran nothing is done again. For sign-in: hold every text and
request of the step against section 3, last paragraph. A reviewer who changed files runs the step's own checks again (not `pnpm verify`); one who changed nothing begins the report with `No changes needed.` Reviews planned for Fable run on it only while the account's Fable usage of
the week is under 70 %; above that the orchestrator replans the review to opus at high and adds the line to `autobuild/FABLE_OWED.md`.
