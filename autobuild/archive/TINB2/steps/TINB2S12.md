# TINB2S12 · Independent isolation review of the whole track

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it
finds, so the track's changes to tenant isolation, sign-in and permissions have their independent
review (`docs/REQUIREMENTS.md` section 12) before the merge, and the owner's rule holds: no
`inbox.*` key may be switched on before TINB2's must-close security items are independently
reviewed (`docs/DECISIONS.md`, "OWNER-CONFIRMED (11 December 2026 …)"). You are that agent: you
start fresh, with this brief only. This review would have run on Fable; under the owner's rule of
9 December 2026 (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high
and a Fable pass is owed.

Examine, in this order, each with its code path (nine points):

1. **Signature before anything** in `packages/server/src/routes/inbox-hooks.ts` (Meta POST and
   GET): exact bytes, `META_APP_SECRET`, constant time, no parse or lookup before the proof.
2. **Per-entry tenant mapping**: each Meta entry reaches only the tenant of its own route
   (`inbox_route_find`, channel row, features); suspended tenants refused
   (`packages/db/migrations/platform/3610_*.sql`: closed tenants and billing stage `shut`); account
   events only through the `whatsapp_account` route of the same tenant.
3. **Uniform refusals** (`packages/server/src/inbox/refusal.ts`): same work and floor for known
   and unknown accounts on the test hook and the widget routes.
4. **Ownership before claim**: the mailbox verification (`inbox/channels/store.ts`,
   `inbox/email/poll.ts`) and the Meta account proof (`procedures/inbox.ts`); no path activates
   an unverified channel; abuse limits and suppression on the verification mail;
   `inbox_route_release_channel` never releases another channel's route.
5. **Connections are the tenant's own** (`procedures/inbox.ts`, `connectors/store.ts`): connector
   and status checked; tokens only as placeholders (`connectors/types/{whatsapp-cloud,meta-messaging}.ts`,
   `connectors/call.ts` `detail` and `raw` cleaned).
6. **The widget token** (`inbox/widget/{token,origins,service,limits}.ts`): domain separation,
   constant time, the session row on every call, origin bound and allowed, rotation revokes,
   CORS (`routes/inbox-widget.ts` or `inbox-hooks.ts`), limits counted before work, the widget
   list showing only `stored`/`sent`/`delivered`/`read` messages of the session's own conversation,
   resume only of a live session of the same channel and origin. **The F-08 exemption** in
   `packages/server/src/app.ts`: exactly `POST /api/inbox/widget/session` and
   `POST /api/inbox/widget/messages`, nothing else (`packages/server/test/security/F-08-origin.test.ts`).
   Signed uploads tied to the session (`pending_files`), completed through the shared checks.
7. **Media** (`inbox/media.ts`, `packages/server/src/files/system-file.ts`,
   `packages/records/src/store/attachments.ts`, `docs/contracts/records.md`): hosts and size
   bounded, scanned before download, a system write claims only system files, one writer.
8. **Secrets and record data**: no token, page token, signing secret or verification token in an
   answer, audit row, event, error or log; no record data outside the store (templates in the
   record, widget list through `inboxRecords`).
9. **Jobs and the send path**: `inbox/send/job.ts` with `inbox/channels/connector-transport.ts`
   (part keys, source `inbox`, the connection of the channel's own tenant, a revoked token handled
   once), the daily `inbox.whatsapp.templates.sync` fan-out over every tenant with `inbox.whatsapp`
   (`inbox/whatsapp/templates.ts`, `inbox/jobs.ts`: one tenant's run touches only its rows),
   `inbox/media.ts`, and the `inbox.channels.verify` procedure's grant, feature and `effect`.

Before your own reading, spot-check TINB2S11's attack tests: for at least cases 1, 4, 7, 9, 13 and 17
of `packages/server/test/isolation/inbox.test.ts` (`TINB2 attack <n>`), revert the guarding line,
see the case fail, and restore it (name the line in the report). A case that still passes is a
finding: make it assert what its title says. Also flag any duplicate of something `main` already
had (builder rule 15: a MUST; repair it by reusing the existing code).

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair here goes to `docs/security/findings.json` (format of `docs/HOWTO.md`
"Close a security finding"; `"step": "open"` with a reason), with an item in `docs/HUMAN_TODO.md`,
then `node tools/checks/findings.mjs --report --write`. Each finding you repair is recorded with
`"step": "TINB2S12"` and `closedBy` naming the test file that contains its id, and
`docs/security/findings.lock.json` gets the same step. Problems outside this track go into your
report under `For the chain session:` (not repaired here, `autobuild/CHAIN.md` rule 7). Finally
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:

    | TINB2 | TINB2S12 | independent whole-track isolation review (design 6, must-close items 1 to 3) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S12:'`: <commit hashes> |

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file.

## Read

- `docs/design/part-36.md` sections 6, D4, D5, D7; `autobuild/SPEC.md` QINB.28 to QINB.33 and "Must-close points handed over by TINB"
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/inbox/**`, `packages/server/src/routes/inbox-hooks.ts`, `routes/inbox-widget.ts`, `packages/server/src/procedures/inbox.ts`, `packages/server/src/connectors/{call.ts,types/**}`, `packages/records/src/store/attachments.ts`, `packages/server/src/files/{system-file,complete}.ts`, `packages/server/src/app.ts` (the widget exemption only), a new additive migration `packages/db/migrations/{tenant,platform}/361*_*.sql` (never an edit of an applied file), with tests under `packages/server/test/**`, `packages/db/test/**`, `packages/records/test/**`
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `autobuild/FABLE_OWED.md` (one row)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack cases of TINB2S11 and TINB (add cases, never loosen one); `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `node tools/checks/findings.mjs --closed TINB2S12`, `--schema` and `--report` exit 0
- `env -u INBOX_KPI pnpm test packages/server/test/isolation/inbox.test.ts packages/server/test/inbox` passes
- `pnpm kpi:k1 --gate` passes (in the background)
- `autobuild/FABLE_OWED.md` holds the `TINB2S12` row; the report lists each of the nine points with what you checked and found, and `For the chain session:`

## Out of scope

- New features; style changes; the acceptance run (TINB2S13).

## For the reviewer (a fresh agent; scope: this step's own repairs)

Review only the repairs this step made: `git log --oneline --grep '^TINB2S12'` and their diffs.
Each is correct, has a test that fails without it, weakens no earlier test, duplicates nothing
`main` has (rule 15: a MUST), and every finding entry is honest. Do not read
`autobuild/reports/TINB2S12.md` before you have formed your own findings. This second look would
have run on Fable; append to `autobuild/FABLE_OWED.md`:

    | TINB2 | TINB2S12 review | review of the whole-track isolation review's repairs done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S12'`: <commit hashes> |
