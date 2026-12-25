# Second independent review of track T12E: the repairs of the first review, and what it did not read (T12Erepairs)

Reviewed: `git show HEAD -- packages docs/THREAT_MODEL.md docs/HUMAN_TODO.md` (the repairs F1 and F2 of
`autobuild/reports/T12Emergemain2.review.md`), and the files that review did not read or only
skimmed. I did not see the work before. Three defects were proven by a test and repaired in the
working tree, one stale line was corrected; nothing is committed.

## Result in short

| # | Finding | Severity | State |
| --- | --- | --- | --- |
| R1 | The first role of the directory's map: a lesser admin saves it, and the directory's next run takes the admin role from an admin (F2 was not complete: the route "map changes") | high for the permission rule (no rights gained), needs the directory to name the person | repaired, test added |
| R2 | A SCIM group patch of very many operations is read in quadratic time: one request of 1 MB holds the one thread of the process for seconds | medium (needs a directory token; reaches every tenant of the process) | repaired, test added |
| R3 | `.env.example` still named the one redirect address, which answers 404 since F1 | low (owner's live check only) | corrected |
| O1 | A directory token outlives its maker's roles and membership (F3 of the first review) | medium | open, unchanged |
| O2 | A directory has no fair-use limit: users, groups, members of a group, accounts of inactive users, the size of a list answer | medium to low (needs a token and hours of preparation) | open, new |
| O3 | A stored OIDC client secret follows an issuer to another path of the same host | low | open, new, outside my two scopes |
| O4 | The cut at `roles.perUser` can drop a greater role when a lesser admin maps more roles to another group of the same person | low, by reading only | open, new |
| O5 | A request that passed the gate ends after its token was revoked | low | accepted, as the builder's test T12E harden 9 says |

F4, F5, F6, F7 and F8 of the first review stay as it left them; I did not look at them again.

## Scope 1: are the repairs F1 and F2 complete?

### F1, an own redirect address per OIDC connection: complete

I found no other way to the same mix-up. What I went through, each by reading
`routes/sso.ts`, `sso/{state,oidc,connections,fetch}.ts`, and the first four also by the cases named:

- **The start.** It sets one cookie per protocol; a second start replaces it. A start at the honest
  connection inside the attack only makes the person sign in as themselves.
- **The answer at the address of another connection, both ways round** (the honest cookie at the
  attacker's address too), the id in another case, a part more after the id: refused before any
  provider is asked, or 404. New case in `packages/server/test/sso/mix-up.test.ts`; it passes on the
  code as the first review left it, so it found nothing.
- **A connection changed or replaced mid-flow.** An id comes from `newId()` and never from the
  caller; the version only grows (`version + 1`); a removed connection is not there. The answer is
  refused (`sso_connection_changed`): existing cases in `oidc-flow`, `harden`, `identity`, `session`.
  One variant I followed to its end: the attacker changes the issuer of the honest connection
  itself to a provider of their own, so the address fits and the honest provider's code does reach
  their token endpoint. It is worth nothing: the change deleted the connection's identities, and
  the code cannot be redeemed without the honest client secret, which the save replaced (another
  host) or which is the subject of O3 (same host).
- **The state cookie.** Signed, bound to the host, the connection and its version. A cookie an
  attacker could plant (their own, validly signed) only lets the person's browser sign in as the
  person or as the attacker (F7), never the attacker as the person: a code reaches no browser but
  the one the provider sent it to.
- **SAML against OIDC.** Separate cookie names and signing labels, and `connection.protocol !== name`
  is refused. SAML sends nothing to a provider, so there is nothing to mix up.
- **Equal issuers in two connections.** Identities are found by connection and subject, so a second
  connection of the same provider has none and falls back to the mailed code. A second connection
  with the honest client id has no client secret that works and no registered address.

The repair rests on the provider sending a code to a registered address only, as the threat model
row says. The adapted tests are as strict as before: each registers exactly the address of its
connection where it registered the one address before; no expectation was loosened. The case that
forges a cookie for Microsoft's `common` issuer now also has the address fit that cookie, so it
still reaches the check it is about.

Left out by F1 and corrected here (R3): `.env.example` named
`https://app.<LIVE_APP_DOMAIN>/api/sso/oidc/callback` for the live check.

### F2, the directory token: not complete; one route repaired (R1), one stays open (O1)

- **Map changes: a defect (R1).** See below.
- **Group writes.** Only the holder of a token writes groups; no procedure of a member does.
- **An existing token.** A lesser admin never learns a token somebody else made. A token of their own
  they can only have made while they covered every held role and every role of the map (F2). For
  somebody greater to appear after that, a member who covers the greater role must give it, and at
  that time no member covers more than the token's maker did; so every case I could build goes
  through the maker being demoted or removed later, or through a staff action. That is O1 (F3 of
  the first review): one cause, still open.
- The tests of F2 are stricter than the one they replaced, not looser.

## R1. The first role of the directory's map (repaired)

Scenario, shown by a test before the repair. A workspace has a directory token an admin made and a map
without a role. An admin holds the admin role and is not yet a user of the directory. A lesser admin,
whom `members.setRoles` refuses to take that role (`exceeds_own_rights`), saves a map with one role
they cover: answered 200, because only the roles of the members the directory managed at that moment
were judged. At its next run the directory names the admin as a user; from then on they hold what the
map gives, and the admin role is gone. The lesser admin needs no token, only the directory's ordinary
run (or to be the person who assigns people in the company's directory).

The first review closed this for the token with the words "every role held is asked, not only those of
people in a verified domain, because a domain can be verified later"; the same holds for the map.

Repair, `packages/server/src/scim/mapping.ts` (`saveDirectoryMap`, `rolesHeld`): when a map names roles
for the first time, the roles taken are every role anybody of the workspace holds, managed or not.
`heldRoles` and the new rule share one statement.

Tests, `packages/server/test/scim/delegation.test.ts`:
- new: "the first role of the map decides for whoever the directory names later"; it failed before the
  repair on all four expectations (200 in place of 422, the map stored, the admin role gone);
- changed: the case "the first role of the map takes what the managed members hold" expected a lesser
  admin to save the first role while a member the directory does not manage held more. That
  expectation was the defect. It now expects the refusal with the exact list of roles, and that the
  managed person keeps their role and the map stays as it was;
- new: the save that case used to show is shown in a workspace where nobody holds more than the lesser
  admin covers, with the managed member then holding what the map gives.

`docs/ARCHITECTURE.md` (the row of `directoryMapSet`), `docs/THREAT_MODEL.md` (a row) and
`docs/DECISIONS.md` (a line) follow.

## R2. A group patch of very many operations (repaired)

`packages/server/src/scim/groups.ts` built the list of member operations of a `PatchOp` anew for each
operation (`[...list, step]`), so reading a body cost the square of its number of operations, before
any database work and on the one thread every tenant of the process shares. Measured before the
repair: 120,000 operations, 45.2 s; a body of 1 MB holds some 25,000 to 30,000 (the same loop alone:
25,000 in 1.8 s, 60,000 in 9.6 s). A token may send 600 requests a minute, so one tenant's token could
keep a process busy without pause. It needs a valid token of a tenant that holds `signin.scim`.

Repair: the list is added to in place. Tests, `packages/server/test/scim/repairs.test.ts`: 120,000
operations are read within 5 s (failed before with 45 s; the bound is far from both on any machine),
and a request of 20,000 operations followed by two real ones does what they say in their order.
`docs/THREAT_MODEL.md` has a row.

The expressions of `filter.ts` and `patch.ts` I timed on adversarial input of 900,000 characters
(unclosed brackets, runs of spaces, of backslashes, of dots): at most 9 ms each; none backtracks.

## Scope 2: what else I looked for in the files the first review did not read

Probed by new cases in `packages/server/test/scim/repairs.test.ts`; all passed on the code as it was,
so they found nothing, and they stay as regression tests:

- **Mass assignment and prototype names in PATCH.** `__proto__`, `constructor`, `prototype`,
  `toString`, `hasOwnProperty`, `valueOf` as a path, as a part of a path, as a part of `name`, as a
  key of a value without a path, inside a member filter and as a key beside `Operations`: 400 for a
  user and a group, nothing changed, no object polluted. A change is built from fixed attribute
  names only; a body's keys are never copied.
- **Filters.** One comparison on a listed attribute; the value is a parameter of the statement.
  Attempts at `or`, at SQL text, at another tenant's address, tenant id and user id: 400, or 200
  with no result.
- **Errors.** 35 requests the server cannot do (wrong types, lone surrogates, control characters, over
  long texts, 20,000 nested brackets, ids that are none, `Bulk`, `.search`): each is a 4xx in SCIM's
  shape; no text names anything sent or stored, a table or a statement.
- **Paging.** Groups paged by three: each group once, none of another workspace, the total constant,
  nothing past the end; numbers outside the safe range are 400.
- **Another tenant's ids.** A user of another workspace is no member of a group here and cannot be
  read or deleted here.
- **Requests at once.** A group that takes somebody in beside their deactivation (8 rounds, both
  orders of sending, with and without a role in the map: without one nothing is written under the
  lock of role assignments); a map saved beside a deactivation (4 rounds); ten creates of one person;
  a create beside a deletion of the same user (4 rounds). Every round ended with no membership, role,
  unit or group for the deactivated person, one user and one member for the creates, and no answer
  of 500. These rounds do not force each interleaving; the one I could not force (the units written
  after the deactivation ended) is taken back by the recomputation's own second look, which I read.
- **A token revoked during a request** (O5): the gate asks once, so a request under way ends. One
  request; the builder's case T12E harden 9 expects it.
- **Deactivated people.** Membership, sessions and open invitations go before the row is written and
  again after it; a sign-on is refused while a token is active and after (`removedByDirectory`). I
  found no way back in that an administrator did not open.

Read and found without a defect: `scim/discovery.ts` (what I read of it), `errors.ts`, `list.ts`; the
diff of `adapters/email.ts` (a cache of the fake inbox by path: test and local use, a message is
written once); the diff of `connectors/secret-box.ts` (`secretsKeysProblem` gives the error text,
which names the variable and never a key); the two email templates (text from the catalog, values
filled in one pass, the tenant's name cleaned and cut to 60 characters by the caller, the code in the
subject as main's sign-in code has it).

## Open findings, with a proposed repair

- **O1 (medium), `packages/server/src/scim/tokens.ts`.** As F3 of the first review, and the only route
  left by which an existing token strips or removes somebody greater, or gives its maker a role by a
  map saved later. Proposed: revoke a member's tokens when they are removed or lose a role, unless
  they still cover every held role and every role of the map; or ask that again when the token is
  used. Either stops the feed when its maker leaves, so the runbook must say that a token is made
  again then. Must be closed before `signin.scim` enters a plan.
- **O2 (medium to low), `packages/server/src/scim/{users,groups,mapping}.ts`.** Not proven by a test,
  by reading: nothing bounds the number of directory users, groups or members of a group but the 600
  requests a minute and the 1 MB of a body. A user sent as inactive takes no seat and still gets an
  account of the platform (`findOrCreatePerson`). `GET /Groups` answers every member of each of up
  to 100 groups (`withMembers`), and a recomputation reads every group of each person. A tenant that
  fills its directory on purpose (100,000 users take about three hours) makes one list answer
  millions of rows on the shared process. Proposed: plan limits for directory users and groups as
  `org.groupsMax` is one; a list page that ends once it holds a fixed number of members (RFC 7644
  section 3.4.2.4 allows fewer than `count`); no account for an inactive user until they are active.
  Written into `docs/THREAT_MODEL.md` as a residual risk. Must be closed before `signin.scim` enters
  a plan.
- **O3 (low), `packages/server/src/sso/connections.ts` `wantedOf`.** A stored client secret is kept
  when the issuer changes to another path of the same host, and is then posted to the token endpoint
  the new discovery document names, on any host (`sso/fetch.ts`). It needs a host on which the
  attacker can publish a discovery document under another path; I know no identity provider where a
  tenant can. Proposed: keep the stored secret only while the issuer is unchanged.
- **O4 (low), `packages/server/src/scim/mapping.ts` `wantedOf`.** Above `roles.perUser` (200 unless a
  plan lowers it) the roles are sorted by id and cut. A lesser admin who maps enough covered roles to
  a second group of a greater admin could push the greater role out. Not proven. Proposed: refuse a
  map that can exceed the limit for one person, or keep the roles a person already holds first.

Noticed outside my scope and not examined further: the link code's guess rate is the shared counter of
main's mailed sign-in codes (five codes an hour per address, five tries each); with a connection of
their own a member who manages members can spend those tries against any member. Each try mails the
person.

## What I read, so nobody takes this for more than it is

- **Read in full:** `packages/server/src/routes/{sso,scim}.ts`; `sso/{state,oidc,connections,fetch,
  secrets,membership}.ts`; `scim/{groups,errors,filter,list,patch,users,provision,mapping,tokens}.ts`;
  `procedures/signin-sso.ts`; `delegation.ts`; `emails/{sso-link-code,sso-domain-unverified}.tsx`;
  the diffs against `b97228fce` of `adapters/email.ts`, `connectors/secret-box.ts`,
  `emails/index.ts` and `emails/locales/en.json`; the whole diff of `HEAD` in `packages` and the four
  documents; `test/sso/mix-up.test.ts`, `test/scim/{delegation.test,support}.ts`.
- **Read in part:** `scim/discovery.ts` (lines 1 to 60 and 150 to 184; the lists of attributes between
  them not); `sso/identity.ts` (lines 36 to 60, 98 to 143, 280 to 345); `emails/text.ts` (the first 60
  lines); `connectors/secret-box.ts` (the first 40 lines); `auth/members.ts` (lines 418 to 478);
  `procedures/members.ts` (`checkRoles`, `refuseDirectoryManaged`); the names of the cases of the
  other SCIM suites, and single cases of `oidc-flow`, `entry`, `deprovision`, `mapping`, `harden`.
- **Not read:** `sso/{saml,protocol,refusal,replay,domains,features}.ts`; `auth/**` beyond the lines
  above; `tools/idp-mock/**`; `packages/db/**`; the migrations; `apps/**`; the bodies of the other
  test files. The merge itself and F4 to F8 of the first review.
- **Not reviewed by anybody else:** the repairs R1 and R2 of this report. R1 adds a refusal and takes
  none away; R2 changes how a list is built.

## Commands run

- `pnpm vitest run packages/server/test/sso packages/server/test/scim`: 22 files, 442 tests passed, on
  the final tree (twice; the second time after the formatter).
- `ERP_CONTRACT=1 pnpm vitest run packages/server/test/isolation/{procedures,sso}.test.ts
  packages/server/test/network/harden.test.ts packages/server/test/request-path/route-limiter.test.ts
  packages/api-contract`: 12 files, 1,108 tests passed, after the repairs.
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: each ok on the final tree.
- Before the repairs: `packages/server/test/scim/repairs.test.ts` (1 failed of 10: the patch of
  120,000 operations, 45.2 s) and `packages/server/test/scim/delegation.test.ts` (1 failed of 12: the
  new case of R1).
- Not run, as the brief says: the full `pnpm verify`, `test:e2e`, the KPI suites. Also not run: the
  `.slow` tests and `pnpm test:live sso`.

## Frozen files changed

None. No file under `packages/*/test/contract/**` or `docs/contracts/**` was changed by this review,
and no migration.

## Files changed by this review

- `packages/server/src/scim/mapping.ts`, `packages/server/src/scim/groups.ts`,
  `packages/server/src/procedures/signin-sso.ts` (a comment).
- `packages/server/test/scim/repairs.test.ts` (new), `packages/server/test/scim/delegation.test.ts`,
  `packages/server/test/sso/mix-up.test.ts`.
- `.env.example`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/DECISIONS.md` (two lines at
  its end).

## Plan changes needed

- T12ES18: add `packages/server/test/scim/repairs.test.ts` to the suite of the directory feed.
- T12ES19: `docs/HOWTO.md` "Give a tenant a SCIM token" and the part on the map: the first role of a
  map can only be saved by a member who covers every role that is held in the workspace.
- UI_DEFERRED (T12E, `company-sign-on`): `signin.directoryMapSet` can answer `exceeds_own_rights` at
  `roleIds.<role id>` for a role somebody holds, when the map gets its first role.
- O1 and O2 each need a step before `signin.scim` enters a plan.

Verdict: ready to merge
