# TUI23 · The independent review of sign-in, link and roles (Fable)

> Started by the track session itself, once, after the gate of `TUI23S19` and before the merge; it is no step of `autobuild/plan.json`. Model `fable`, effort `high`, by an agent that did not see the work. Above 70 % of the account's weekly Fable usage, or when the usage cannot be read, the same brief goes to `opus` at `high`, so that the merge does not wait, and the session adds a row to `autobuild/FABLE_OWED.md` (track TUI23, this file, the commits).
>
> Rule 4 for reviewers in `autobuild/RULES.md` ("run the step's commands") does not hold here: every suite was green at the gate. You run **single test files** you doubt, or one you write to prove a finding. No whole suite, no browser suite, no build, no `tools/verify.mjs`, no K1, no K2. You wait for nothing.

## What it is about

A company's own customers sign in to a portal with an e-mailed code, or open one record by a secret link without signing in. The company's admin invites them, gives them roles, makes and ends links; the builder writes the roles. This track built the screens. The server's rules stood before it and are not to be judged anew, except where this track changed a line.

## Read

- `autobuild/SPEC.md` section 5 (what must hold) and facts 1 to 4, 9, 11, 12, 14 to 16 of section 2. Nothing else of the spec.
- The report `autobuild/reports/TUI23S19.md`, its lines `Attacks:`, `Server rules changed:`, `Not covered:`
- `autobuild/reports/TUI23S19.review.md`: what the first reader of S19 repaired and left as it is. `docs/THREAT_MODEL.md`, "The portal in the browser (track TUI23)": the risks that were accepted; say so if one of them should not be

These files and what they call; not the whole diff. "(diff)" means only the changed lines: `git diff $(git merge-base HEAD origin/main) -- <file>`.

- **The link's token and the order of start**: `apps/portal/src/{link-token.ts,link-session.ts,link-page.tsx,main.tsx,router.tsx}`, `packages/runtime/src/data/cache.ts` (diff)
- **Sign-in, session, sign-out, another person**: `apps/portal/src/{session.ts,next.ts,signin-api.ts,api.ts}`, `apps/portal/src/views/{root,signin,signed-in,profile,home,unavailable,not-found}.tsx`
- **What a customer's page can ask and draw**: `apps/portal/src/{runtime-api.ts,page-data.ts,registry.ts,pages.tsx}`, `packages/blocks/src/portal.ts`, `packages/blocks/src/fields/Files.tsx`, `packages/runtime/src/data/files.ts` (both open the secret address of a private file), `packages/blocks/src/fields/FieldValue.tsx` (diff)
- **What the build tells an outsider**: `apps/portal/{vite.config.ts,catalog.ts,index.html,vercel.json}`
- **The server**: `packages/server/src/{design,design-choice}.ts`, `packages/server/src/portal/routes/index.ts` (diff), and the names of all other changed files of `packages/server/src`, `packages/permissions`, `packages/config/src` (`git diff --stat`); any of them that is no entry of the settings is read
- **The company's side**: `apps/client/src/views/settings/portal-links/{LinkDrawer.tsx,link-form.ts,queries.ts}`; `apps/client/src/views/settings/portal/{access.ts,queries.ts,Values.tsx,People.tsx,PersonDrawer.tsx,PersonActions.tsx,person-form.ts}`; `apps/client/src/views/settings/members.tsx` (diff: which role ids are sent); `apps/client/src/views/settings/domain-page.tsx`, `apps/client/src/views/settings/portal-domain.tsx`
- **Writing what outsiders may read**: `packages/builder/src/roles-editor/{portal.tsx,portal-model.ts}`, `packages/builder/src/roles-editor/{RolesEditor.tsx,model.ts,copy.ts}` (diff; `addRoleOps` writes the audience, a copy keeps it), `packages/builder/src/portal-notes.tsx`
- **The tests that claim it**: `apps/portal/test/attacks.test.tsx`, `e2e/portal/attacks.spec.ts`, and of the others the file that belongs to a doubt

## Questions, each answered in the report with file and line

1. Can the token of a link, a link's address or the address of a file leave the page it belongs to: into an address, a referer, a log, an error text, a cache key, a storage other than the token's one key, another tab, another origin? Can anything run or send before the token has left the address?
2. Can anything lead a person to another site, or show them another person's data: `next`, `#email=`, a page's action, a sign-out without an answer, a reload, the back button, a second tab, an answer that comes late, a link opened over a session and the reverse?
3. Does a screen promise a right the server does not judge, send more than was changed, or widen a role or its audience without saying so? Can a member get a portal role, or a customer a permission of a member, through these screens?
4. Does the portal's build, its catalog, its bootstrap or a refusal tell an outsider anything about the company's members, about whether an e-mail address or a link exists, or about the platform?
5. Where a rule of the server was changed: is it the smallest change, and does its isolation or matrix case fail without it?

## Report

`autobuild/reports/TUI23-fable.review.md`: first line `STATUS: DONE`; the model that ran; findings, most serious first, each as MUST or SHOULD with file, line, the way it is used against somebody and the smallest repair; then the five answers; then what was not looked at. Repair nothing. The session has each MUST repaired on opus with a test that fails without the repair, and asks a fresh agent of this model to look at those repairs alone.
