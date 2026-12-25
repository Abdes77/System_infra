# TIMPL1S02: Attack cases first

## Outcome

Two new test files hold the attack cases of the shelf, written before the thing they attack. They typecheck, run, and
every case fails for one reason: the tables, functions and procedures are not there. Everything else stays green.

Track TIMPL1 builds the shelf of learned import profiles: a workspace offers how the columns of a file
map to fields, staff publish it as a profile that names no workspace, and any workspace may then read
it. The platform tables are shared between workspaces, so **nothing of one workspace's data may reach
another through them**. Nothing calls the functions until a later track (TIMPL). `docs/design/part-40-changes.md`
is "the design"; decisions L3 to L9 are its section 6.

## Read

- The design: section 6 (L4, L5, L7, L9), section 7, and cases 18, 20, 22, 24, 25, 26, 37 of section 9.
- `packages/server/test/isolation/settings-module.test.ts` (first 120 lines: style; and `withConn`), `packages/server/test/isolation/portal-domains.test.ts` (functions called as `erp_client`), `packages/server-admin/src/testing.ts`
  (`staffApp`, `signInStaff`), `packages/server-admin/test/settings-presets/setting-presets.test.ts`, `packages/server/test/intake/learned/wrong-bodies.ts`.
- Never read these whole; search the anchor, read around it: `docs/design/part-40-changes.md` (`^## 6`, `^\*\*L`, `^## 7`, `^18\.`); `packages/server/test/isolation/world.ts` (`^export`).

## The surface to attack (later steps build exactly this)

```
platform_api.intake_profile_offer(p_tenant_id uuid, p_offer_id uuid, p_offered_by uuid, p_signatures text[], p_body jsonb, p_unfamiliar text[]) returns void
platform_api.intake_profile_offers_of(p_tenant_id uuid)
  returns table (id uuid, state text, offered_by uuid, offered_at timestamptz, reviewed_at timestamptz, reason text, profile_name text, body jsonb)
platform_api.intake_profile_withdraw(p_tenant_id uuid, p_offer_id uuid) returns void
platform_api.intake_profiles_by_signature(p_signatures text[]) returns table (id uuid, name text, version int, signatures text[], body jsonb)
platform.intake_profiles_lock() returns void     -- one transaction advisory lock; for erp_admin and the functions above, refused to erp_client
```

Order of every change of the shelf: the advisory lock first, then the offer's row; state is read only after the lock. Refusals: `raise exception '<CODE>'` with `TENANT_NOT_FOUND`,
`TOO_MANY_OFFERS` (50 open), `INVALID_OFFER` (any null argument; a null element or more than one dimension in an array; signatures not 1 to 20, not 64 lower-case hex, or doubled; a body that is no object or over 65,536 bytes;
over 2,000 unfamiliar entries, or one that is empty or over 60 characters). A withdrawal of an id never offered is remembered, so a later offer of it does nothing. Tables `platform.intake_profiles` and
`platform.intake_profile_offers` with the columns of design section 7. Staff procedures `staff.intakeProfiles.offers | offer | publish | reject | list | get |
rename | retire`, permission `intake.profiles` (owner only). Inputs: `offers { state?, cursor? }`, `offer { offerId }`, `publish { offerId, name, confirmHeaders,
profileId?, replace? }`, `reject { offerId, reason }`, `list { state?, cursor? }`, `get { profileId }`, `rename { profileId, name }`, `retire { profileId }`.
The inputs of the four changing procedures are strict: an unknown member refuses. Publish answers `{ profileId, version }`. Refusals of publish: `VALIDATION` with issues; `CONFLICT` when the offer is no longer open or the profile not published.

Call SQL functions by their text and staff procedures by their path (`staff.call('staff.intakeProfiles.publish', input, cookie)`), so both files typecheck today.

## File 1: `packages/server/test/isolation/intake-profiles.test.ts` (green in S03)

Tenants A and B of the file's own. Each text carries a planted word of its own (`plantedheader<run>`), signatures are unique to the run. Published
profiles are planted as `migrator`, since publishing is staff's. "In no row" is a search of `x::text` over **every** table of schema `platform`, read from the catalog.

| Title starts with | At least | Input | Expected |
| --- | --- | --- | --- |
| `case 18:` | 3 | `offers_of(B)` with offers of A and B; `withdraw(B, <A's offer>)`; `offer(B, <A's offer id>, ...)` with B's text | only B's rows; A's row unchanged byte for byte, the call answers as for an id that does not exist; A's offer unchanged and B learns nothing |
| `case 20:` | 5 | (1) a body of 70,000 bytes, an array, a text; (2) 0 and 21 signatures, one of 63 characters, one in capitals, one twice; (3) null for each of the six arguments; (4) a null element and a second dimension in each array; (5) an `unfamiliar` entry of 5,000 characters, an empty one, 2,001 of them | `INVALID_OFFER` each, nothing stored, and the planted word is not in the error's message, detail or hint |
| `case 22:` | 1 | A's offer published; B asks by its signature | exactly the five columns; nothing holds A's tenant id, the offer's id, A's user id, a time or a count; a retired and a withdrawn profile are not answered |
| `case 25:` | 1 | A withdraws an open, then a published offer | `body` null, `unfamiliar` empty, the profile `withdrawn` with null `body`; the planted word is in no row of the platform |
| `case 26:` | 3 | the functions `erp_client` may execute whose name or body names `intake_profile`; select, insert, update and delete on both tables as `erp_client`; the lock helper as `erp_client` | exactly the four names; every statement and the helper refused with 42501 |
| `case 37:` | 2 | offers of A (text a) and B (text b) behind one profile. (1) it holds a, A withdraws. (2) both have the same body, A withdraws | (1) the profile is withdrawn, a is in no row, B's offer is `offered` again with its text. (2) the profile stays published, B's offer stays `published` |

## File 2: `packages/server-admin/test/intake-profiles/attack.test.ts` (green in S04)

Its helpers go into `packages/server-admin/test/intake-profiles/support.ts`, which S04 and S05 use: plant an offer or a profile, the test template, a body with a planted word, `rowsHolding(word)` (every table of
schema `platform`), hold a lock and wait until another session waits for it. Offers are planted as `migrator` (a bad body cannot come through a good server). The template is one published by the test, with a type, two fields and labels.

| Title starts with | At least | Input | Expected |
| --- | --- | --- | --- |
| `case 20:` | 5 | publish of a body with: an extra member; a long text in `join`; a `fieldKey` and a `typeKey` the template lacks (also in `match` and `also`); 21 tables; a header that is an e-mail address in the offer's `unfamiliar` | `VALIDATION`, no profile, the offer still `offered`, no text of the body in the answer |
| `case 24:` | 3 | support on each of the eight procedures; `confirmHeaders` one short; one too many; and the staff-side list when the offer's own list is empty | `FORBIDDEN` each with no audit row; `VALIDATION` each, nothing published |
| `case 37:` | 4 | (1) two offers behind one profile, `publish` with `profileId` and `replace: true`, then the newer one is withdrawn; (2) publish, then withdraw, one offer; (3) `publish` with an extra member `headers` and (4) `reject` with an extra member `note`, each holding the planted word (the audit keeps the raw request, `packages/server-admin/src/app.ts`) | (1, 2) the text is in no row of schema `platform`, `platform.staff_audit` included; `confirmHeaders` stands there as `[redacted]`; (3, 4) refused, nothing changed, the word in no row of `platform.staff_audit` |
| `race:` | 4 | (1) withdraw against publish of one offer, both orders; (2) two offers of one profile withdrawn at once; (3) publish against reject of one offer, both orders; (4) an offer joins a profile while the offer behind it is withdrawn. A test transaction holds the offer's row, the first call waits for it, the second is started, and `pg_locks` (`not granted`) says when each waits: no sleeps for luck | never a published profile without an offer in state `published` behind it; the loser gets `CONFLICT` or does nothing; no deadlock, no 500 |

The staff answers of `offers` and `offer` are also searched for A's tenant id, its name and the offering user's id: none is there.

## Rules for these files

- No `skip`, `only`, `todo`, `fails`, retry or timeout. Do not change `world.ts`, `isolation-inputs`, `client-functions.test.ts` or `platform-api.test.ts`: their entries
  would turn every isolation file red, so S03 adds them (deviation from the spec's outline, decided in the plan).
- Every case must fail today **inside the case** (plant in the test or in a helper it calls, not in `beforeAll`, else vitest marks it skipped), with
  a message that names `intake_profile`, `intakeProfiles` or 404. The gate checks that.
- You cannot see these cases pass. So try them once: write a throw-away draft of the tables and functions into a scratch database made from `erp_test`
  (as `tools/kpi/k1-selftest.mjs` does) or in a transaction that is rolled back, run your SQL against it, then remove it. Say in the report what you tried.

## Do not change

- `packages/intake` (another track's unmerged work): no change and no stand-in of it. If something is
  missing or wrong there, report `STATUS: BLOCKED` with the exact name.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`). No frozen clause changes in
  this track; if one seems needed, stop and report `STATUS: BLOCKED`.
- The plan, the briefs, `autobuild/steps/` and every build tool.
- Any product code, and any existing test.

## Decision to write

- The inputs of K1, the surface list and the planting in `world.ts` come with the functions in S03, not here.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat).
- Your gate, printed: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPL1S02').checks)console.log(c.cmd||c)"`.
  First run `node autobuild/steps/timpl1-checks.mjs static` (typecheck, lint and check side by side) and your own test files. Never two test runs at once: they share one database.
- Then the full run, once, in the background (17 to 30 minutes):
  `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpl1/TIMPL1S02.log 2>&1 &`, and wait with
  `timeout 240 sh -c 'until tail -n 1 .tmp/timpl1/TIMPL1S02.log | grep -q "^exit "; do sleep 5; done'`, repeated. Right after it ends, before any other verify command (it empties
  the folder): `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S02-verify.json`. The gate reads that copy **and** the log. It must exit 1 only because of the red attack files this brief names. Report line: `Verify: red only in the attack cases`, alone on its line; also `Verify time: <s> s`.
  **Any change of code after the run began needs a new full run**, a comment or a format too: the gate compares the files' times with it. The report and `docs/` may still change.
- A failing test outside your work: run its file alone. If it passes, run the full verify again and note it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never skip, retry, loosen or raise a limit.
- A report line this brief names is **one line that starts at column 0** with the given words and goes on after the colon: no list sign, no bold, no line break; for example `Attack cases changed: none`.
- Decisions: lines at the end of `docs/DECISIONS.md` under `## Final build, track TIMPL1` (make the heading if it is not there), each `- TIMPL1S02: ...`. Change no line of another track.
- No commit, no push. Under `autobuild/` write only your report.

## For the reviewer

- You changed no code: do **not** run the full verify; the builder's run stands. Run the step's own checks (the gate, printed as above) and say so.
- You changed code, or a test: run the full verify as above when you are done, keep its log and JSON under the same names (they replace the builder's), and write `Verify after the review: <result>, <s> s` in your report. The gate fails without it.
- Confirm that `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. List changed frozen files (none expected).

## Done when

- Both files and `support.ts` exist with every title of the tables; each case runs and fails for the missing thing only.
- The full verify fails in these two files and in no other.
- The report has `Red cases:` with every title and its failure message in short.
- Typecheck, lint and check pass; the decision is written.
