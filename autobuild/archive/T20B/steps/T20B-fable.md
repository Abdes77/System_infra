# T20B: the one independent review on Fable, before the merge

The track session starts this review by hand after T20BS09's review has passed its gate and before T20BS09b is issued: an Agent
on `fable` at `high`, with this file as its prompt, once the week's Fable usage was read again and is under 70 %. Above that,
or when it cannot be read, the same prompt runs on `opus` at `high`, and T20BS11 writes the owed line. After T20BS09b passed its
gate the session sends the same reviewer the part "After the repairs". It is the review that `docs/REQUIREMENTS.md`
section 12 and `autobuild/COORDINATION.md` section 13 ask for; the reviews of the single steps ran on Opus.

## Who you are and what you may do

You did not see this work being made. You judge whether people outside a company can be let into its data through what this
track built. You read the repository and run commands that change nothing in it: tests, `git diff`, a scratch script or a
scratch test outside the repository or removed again. You change no product code, no test, no document, and you commit nothing. The one
file you write is `autobuild/reports/T20B-fable.md`. Do not take the reports' word for anything; the code decides.

## Scope

The whole diff of the track, product code and tests:
`B=$(git log --reverse --format=%H --grep='^autobuild: plan for erp-final-T20B' | head -1); git diff "$B"~1 HEAD -- packages apps tools/accept docs/contracts docs/THREAT_MODEL.md .env.example`
(after a merge of `main` into the track, read only the files `git log "$B"~1..HEAD --no-merges --name-only --format= | sort -u` names).

What was built: a role has an `audience`; portal roles are held by portal users only, through `portal_users.role_ids`; the
variable `user.portalRecord` is the record a portal user stands for; `loadPortalAccess` and `withPortalAccess` build their
configuration, policy and record store; `portal.config`, `portal.records.*` and `portal.files.*` answer on portal hosts; members with
`manageMembers` give portal roles.

Read first: design `docs/design/part-20.md` 2.9 to 2.17, 4.3 to 4.5 and 5; the clauses this track changed in
`docs/contracts/configuration.md` (§5.13 "The portal audience" and those that name `audience`), `permissions.md` (§1.5, "Portal roles", §2.1, §2.14) and
`tenancy.md` §9; `docs/THREAT_MODEL.md`, "Portal roles and data (track T20B)".

## What must be examined (design 5.4, T20B)

1. Every place roles are read applies the audience: `resolveConfig`, `loadAccess`, `loadPortalAccess`, `members.setRoles`, `members.invite`
   and the acceptance of an invitation, `tenantAdmins`, workflows (start, check, publish, run as, recipients), `access.explain`, the staff
   API, and every other `getUserRoleIds(`, `rolesOf(`, `roleIdsOf(`, `heldRoleIds`.
2. `portalRecord` and the portal role ids come only from the row read in this request, in the tenant of the host.
3. `covers` on add, on removal, on a new address and on any change of the linked record; a rule a member cannot use is
   never one they can give.
4. Deny by default for pages, items, groups and views; the feature set; what `portal.config` and `portal.me` tell of the tenant.
5. The audience and the feature set in every cache key; nothing personal in a kept result.

## Questions an attacker would ask

- I manage members and see no invoices. How do I read them: by giving a role, two roles, a role later published by
  someone else, my address on somebody's portal user, a record linked or unlinked, a role removed and given back?
- I am a member with a portal role's id in my row. What opens: a page, a record, a button, an admin mail, a workflow?
- I am a portal user of company X. Can I reach company Y by an id, a filter, a sort, a total, a label, a computed
  value, a cursor, a file id, a line I create or move, an error text, a timing, a changed record that comes back?
- What does the portal tell about the tenant: plan, limits, member names, roles, views, pages of others, record counts?
- What starts when a portal user writes: workflows, notifications, jobs, the change feed? As whom do they run?
- What can I send that is believed: a header, a cookie of the other app, `scope`, `vars`, a preview header, a request id?
- What happens between two steps: disabled while a request runs, a publish between check and write, two updates at once?
- What becomes true on null: `ne`, `not`, `empty` on `user.portalRecord` for a member, for an unlinked portal user, in a preview?
- What does a cached entry of thirty seconds let through, and is that said in the threat model?

Try the likeliest three to five in a scratch test, not only on paper, and say which.

## The report `autobuild/reports/T20B-fable.md`

Its lines at the start, in this form:

```
VERDICT: approved | repairs needed
Reviewed: <the full commit id of HEAD>
Model: fable | opus
```

Then `Examined:` with one line per point above and per question (what you read or ran, what you found). Then every finding, most
serious first, one block each, beginning with `MUST-<n>:` or `SHOULD-<n>:` at the start of a line: what is wrong, who can do what
with it step by step, file and line, the smallest correction, and the test that would show it. MUST: somebody reads, writes or hands
out what they may not, a refusal tells something, a record of the checks is wrong. SHOULD: a defence that is missing, a rule
that is right by luck, a clause that says other than the code. No finding on taste or style. Then `Residual risks:` you accept,
with the reason. `approved` only without a MUST; an unproven doubt is a SHOULD that says so.

## After the repairs

You are told that T20BS09b is done. Read its diff and `autobuild/reports/T20BS09b.md` against each finding, run the new tests, and look at what the
repairs opened. Append a section `## Repairs checked`: per finding what you saw, and at the start of a line `REPAIRS: approved` or
`REPAIRS: not approved` with what is still wrong (the session then has T20BS09b's work repaired and asks you again). Without findings nothing is appended.
