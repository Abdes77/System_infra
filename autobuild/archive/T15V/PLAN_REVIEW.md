# Plan review of track T15V

One round, three read-only critics on Opus at high (completeness and architecture, which would
have run on Fable; step design; model, effort and cost). 7 MUST and 31 SHOULD findings; the
planning agent applied all of them (one, the BUILD_REPORT model section, applied differently:
the T15T section does exist). A second round was not needed. The plan went from 9 to 10 steps
(the shared vendor request split out of the VIES step), `models` lost `fable`.

Reviews that would have run on Fable and run on Opus at high instead (FABLE_OWED lines written
after each): T15VS01, T15VS04, T15VS05, T15VS07. The plan's completeness critic also ran on Opus.

Remaining validator warnings: T15VS04 brief over 140 lines (kept as one unit: its invariants
are decided together); last step is documents, after acceptance (CHAIN.md order).

## Findings and orchestrator decisions


## Models and cost critic
1 MUST plan.json models still lists fable; ladder attempt 4 / review try 3 / retry pick top tier. Fix: "models": ["haiku","sonnet","opus"] (as archived T15T).
2 MUST T15VS02 review opus/medium -> opus/high (it may repair vendor-http.ts; reviewer checks each assertion against brief table and D13).
3 SHOULD split S01: (a) vendor-http.ts + its own vendor-http.test.ts, opus/high, review opus/high; (b) vies.ts + fixture, sonnet/high, review opus/medium. [APPLY: split; renumber steps T15VS01..T15VS10 in dependency order]
4 SHOULD integrate step on opus/high with review null (always-run checks prove mechanics); update why. [APPLY]
5 SHOULD wiring step review: null, and the integrate brief explicitly covers S05's live-skip logic and .env.example secret comment in its combined-diff read. [APPLY]
6 SHOULD record owed Fable reviews: reviews of the access-point adapter, its stand-in/key-leak step, harden (and vendor-http) would have been fable/high; write one line each in autobuild/FABLE_OWED.md (track's) — put the instruction in PLAN_REVIEW.md / plan notes. [APPLY; the orchestrator writes the lines after each such review]
7 SHOULD acceptance builder runs only short items (accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1 --strict, KV1 count, validate --pass K1, --floor, live checks); gate keeps test:e2e. [APPLY, combined with step-design finding 1 below]

## Completeness and architecture critic
1 MUST e-invoice fixture default in production -> fake "delivered" for real invoices. Fix: unset EINVOICE_SOURCE gives fixture only when APP_ENV (trim, lowercase) is development/test, else off (null); explicit fixture allowed. DECISIONS correction to 4.3; source: test (no source + APP_ENV=production -> null); update .env.example comment, wiring test production case, HUMAN_TODO, ARCHITECTURE (null means T15S treats Peppol unavailable).
2 MUST idempotencyGuid from idempotencyKey alone collides across tenants on one shared Storecove account. Fix: derive from providerRef + "\0" + idempotencyKey; fixture map keyed on pair; stand-in send case (same key, different providerRef -> different guid); adjust harden probe 6.
3 MUST key leak through fetch errors (undici puts header value in TypeError message). Fix: VendorHttpError never carries underlying error or its message (only kind + origin+pathname); STORECOVE_API_KEY trimmed and must match ^[\x21-\x7e]+$ else not_configured naming only the variable; stand-in case where injected fetch throws TypeError containing KEY, assert absent from error, cause chain, util.inspect.
4 SHOULD vendor-http.ts bypasses egress gate (check flags only global fetch calls). Fix: kept test scanning packages/*/src and apps/** for imports of adapters/vendor-http, allowing only vies.ts and einvoice.ts; same rule in header comment.
5 SHOULD Storecove docs behind sign-in; status mechanism unconfirmed (maybe webhooks/pull queue). Fix: decision rule — if no per-submission status endpoint confirmed, implement on remembered mechanism, write "status path unconfirmed" in DECISIONS + HUMAN_TODO, docs step lists it in BUILD_REPORT "not verified". Name Invoice Ninja's Storecove gateway (Elastic License 2.0) as never to copy.
6 SHOULD fixture state in process memory; API and worker are separate processes. Fix: well-formed FIXSEND-… id unknown to this process answers delivered; not_found only for ids not in fixture shape (DECISIONS line) — or file-backed like other stand-ins.
7 SHOULD registerSender two calls not atomic. Fix: if second call fails, try once DELETE /legal_entities/{id}, ignore its error, throw original; assert in stand-in register-sender case.
8 SHOULD THREAT_MODEL misses Peppol identifier registration (tenant registering another company's org number could divert its e-invoices). Fix: T15V row in THREAT_MODEL + ARCHITECTURE line: adapter trusts peppolId; T15S must check it belongs to tenant's own legal entity.
9 SHOULD STORECOVE_URL http: allowed outside production. Fix: http: only for loopback (127.0.0.1, ::1, localhost); https otherwise; source: test.
10 SHOULD Storecove scheme table minimum: 0007, 0088, 0192, 9955, 0208 (design 4.2) with Storecove names from memory, marked unconfirmed in HUMAN_TODO, each tested in stand-in step.
11 SHOULD timing checks flaky: timeoutMs ~500, assert elapsed < timeoutMs + 2000.
12 SHOULD GR/EL: for GR strip GR or EL prefix (requester too); harden compares countryCode with the code sent (EL); drop empty requestIdentifier like '---' names.
13 SHOULD Swedish VAT numbers end in 01, so the fixture's even-last-digit rule never makes one valid. State in vies.ts header and ARCHITECTURE ("use another member state's number for a valid fixture answer").
14 SHOULD docs brief points at a T15T section of BUILD_REPORT that does not exist here; point to "## Final build, track T14R".

## Step-design critic
1 MUST acceptance --floor cannot pass: test:a11y entry 27 < 28 floor (and test:e2e 169 < 179). Fix: add test:a11y to the --only list in the brief and plan check; tell builder --floor reads every recorded browser suite. [Reconcile with cost finding 7: builder may run test:a11y if short; heavy test:e2e runs in the gate; make the checks consistent and passable.]
2 MUST VIES outage fails the live step: skip also on http_5xx and http_429; fail only on other http_4xx, bad_answer, redirect.
3 SHOULD wrong VIES request shape found live has no repair path. Fix: the VIES build step's vendor check does one real POST (host reachable) and records the answer in its report (no real company's number needed beyond a made-up one); or let wiring step repair field mapping in vies.ts.
4 SHOULD harden's "safer" choices can break protected tests. Fix: VIES/einvoice stand-ins echo request countryCode/vatNumber; harden rules exact: mismatch only when countryCode present; http: refusal per completeness finding 9 (loopback allowed) consistently from the start; harden's own tests use a different receiver.
5 SHOULD split S01 (same as cost 3) with vendor-http.test.ts: timeout during body, byte limit with and without content-length, every redirect refused, message carries only origin and path. Later steps keep vendor-http.test.ts unchanged.
6 SHOULD access-point step: vendor-http.ts additions — move to Owns with "additions only, VIES and transport tests unchanged". Require einvoice.ts header comment listing each call (method, path, body fields, answer fields, state mapping, scheme table); stand-in and integrate steps read it.
7 SHOULD acceptance step can edit KV1 test files unreviewed: protect vies.test.ts, einvoice.test.ts, vendor-http.test.ts, t15v-dodges.test.ts, t15v-wiring.test.ts there; report BLOCKED instead.
8 SHOULD every brief: "pg_ctlcluster 16 main start first; every vitest run applies migrations".
9 SHOULD add packages/server/test/money/fx-adapter.test.ts and fx-adapter-dodges.test.ts to Read of the vendor-http, VIES stand-in and harden steps.
10 SHOULD timeout bound (same as completeness 11); "under 30 s, no connection outside 127.0.0.1" needs a command (fetch spy + stand-in request count) or drop.
11 SHOULD integrate brief file list: add packages/server/package.json and pnpm-lock.yaml to match gate regex.
12 SHOULD HUMAN_TODO numbering: track-scoped numbers (9.T15V-1, 5.T15V-1, 1.T15V-1) as T04 did; one VIES live-confirm item only (no duplicate between build and docs steps).
13 SHOULD GR/EL: strip either prefix; fixture name uses the sent code (EL). (consistent with completeness 12)
