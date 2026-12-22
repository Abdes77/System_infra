# TKNWS11 · Independent review of the whole track

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it
finds, so the track's changes to tenant isolation, permissions and the outgoing-call gate have
their independent review (`docs/REQUIREMENTS.md` section 12; design part 37 section 5) before the
merge. You are that agent: you start fresh, with this brief only. This review would have run on
Fable; under the owner's rule (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs
on Opus at high and a Fable pass is owed.

Examine, in this order, each with the code path named:

1. The gate policy per crawl (`packages/server/src/knowledge/site.ts` `siteOf`, `sitePolicy`;
   `sources.ts` `addSource`; `crawl.ts`): only the site's host and its `www.` twin, `maxRedirects`
   0, `timeoutMs` 5000, 2 MiB, every call through `egress()`; the add-time check is the gate's own
   `check`; nothing calls out another way (`node tools/checks/egress-only.mjs`).
2. Redirects and robots: the crawl follows at most 3 hops itself, each checked by the gate and by
   robots.txt of its own host before it is requested; robots.txt per host; an error or 5xx on the
   start host closes the run; the user agent names `VanyreBot`.
3. Slices and limits: at most 8 pages, 16 MiB and about 14 s a slice (no request starts that could
   end past it), 60 pages, depth 3, 300 rows per source; writes refused after the signal and never
   through `ctx.commit`; the job always progresses or ends; a last attempt leaves the source
   `failed`; a stale `queued`/`crawling` source (30 min) can be crawled again; the daily cap of 3
   crawls keyed by host so remove-and-add does not reset it.
4. The quote checks and store rules (`packages/knowledge/src/extract.ts`,
   `packages/server/src/knowledge/extract.ts`): nothing unchecked is stored; nothing breaks a table
   check; a person's edit or archive is never changed; manual and import facts win; the 500 cap
   holds under concurrency; extraction problems stay on the page row.
5. Prompt text as data (`packages/server/src/knowledge/model.ts`): page text, title and URL only
   inside the `<page>` block, unable to close it; the system prompt fixed; one forced tool; no own
   model loop (builder rule 14); 8,000 characters, 1,500 tokens, 12 s, no SDK retries.
6. The AI allowance and the billing stage: checked before every call; `ai_requests` and
   `ai_tokens` written in every outcome; refused calls never reach the model; the last attempt's
   mark written before the call.
7. Tenant scoping of `coreFacts` and `retrieveKnowledge` (`packages/server/src/knowledge/retrieve.ts`),
   of both jobs (payload ids re-read in the run's tenant only) and of the ten procedures.
8. Answers, audit rows, job failures and log lines hold no page text beyond what the contract
   names, no person id and no secret.

Before your own reading, spot-check TKNWS10's attack cases: for cases 4, 5 and 11 of
`packages/server/test/isolation/knowledge.test.ts` revert the guarding line, see the case fail,
restore it, and name the line in your report. A case that still passes is a finding: make it
assert what its title says.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair here goes to `docs/security/findings.json` (format of
`docs/HOWTO.md` "Close a security finding"; `"step": "open"` with a reason, one item in
`docs/HUMAN_TODO.md`); each finding you repair is recorded with `"step": "TKNWS11"` and `closedBy`
naming the test file that contains its id, and `docs/security/findings.lock.json` gets the same
step (`"step": "TKNWS11"`); then `node tools/checks/findings.mjs --report --write`. Problems outside the track: a row
in `autobuild/FINDINGS.md` and a line in your report under `For the chain session:`. Flag (and
remove, keeping behaviour) any duplicate of code that already exists on main as a MUST (builder
rule 15, "reuse before port"): a second fetch or address check beside the gate, a second
HTML-to-text or robots parser, a model loop beside `askModel`, a second usage or rate counter.
Finally append to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TKNW | TKNWS11 | independent whole-track review (gate policy, redirects, robots, quote checks, prompt as data, AI allowance, tenant scoping) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.md |`

## Read

- `autobuild/SPEC.md` (whole); `docs/design/part-37.md` sections 2, 4, 5 and 10
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/knowledge/src/**`, `packages/server/src/knowledge/**`,
  `packages/server/src/procedures/knowledge.ts`, `packages/api-contract/src/contract/knowledge.ts`,
  `packages/server/src/adapters/model.ts` (only the track's two options), with tests under
  `packages/knowledge/test/**`, `packages/server/test/**`
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md` (only
  through `node tools/checks/findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per
  open finding), `autobuild/FINDINGS.md`, `autobuild/FABLE_OWED.md` (one row)

## Do not change

- Every frozen file; `packages/egress/**`; `tools/kpi/**`, `tools/checks/**`; the attack cases of
  TKNWS10 (add cases, never loosen one); the migrations 3700–3702; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TKNWS11`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/knowledge.test.ts packages/server/test/knowledge` passes
- `pnpm kpi:k1 --gate` passes (in the background)
- `autobuild/FABLE_OWED.md` has the `| TKNW | TKNWS11 |` row
- your report lists each of the eight points with what you checked and found, the spot-checks,
  and `For the chain session:`

## For the reviewer (independent review of TKNWS11's repairs)

You did not see this work. Review only the repairs this step made (its diff since TKNWS10's
commit), as the independent review of changes to isolation, permissions and the gate (Opus at high;
Fable owed): each repair is correct, has a test that fails without it, weakens no earlier test, and
every finding entry is honest. Flag as MUST any duplicate of code that already exists on main
(builder rule 15). Do not read `autobuild/reports/TKNWS11.md` before you have formed your own
findings. As your last change before the report, append to the table of `autobuild/FABLE_OWED.md`:
`| TKNW | TKNWS11 (review) | independent review of the whole-track review's repairs done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.review.md |`

## Out of scope

- New features; style changes; the acceptance run (TKNWS12); documents (TKNWS13).
