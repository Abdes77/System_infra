# TWEMS06 · Independent review of the client on a stranger's website

## Outcome

An agent that saw none of the work has tried to make the client leak a visitor's token or words, mix two visitors or harm the page it stands on. Each attack is a test
that stays. Faults are repaired. (Design part 37, section 5.)

**Group B.** TINB2 is merged and TWEMS05 is done: the review judges the client against what the real server does. Read the code before any
report of earlier steps. A second agent, which saw neither the building nor the attack, reviews this step.

## Read

- autobuild/steps/TWEM-common.md, TWEM-wire.md and TWEM-verify.md; `grep "^- TWEMS01: D" docs/DECISIONS.md`
- autobuild/steps/TWEMS03.md, "Interfaces" and "Rules" (what the client promises)
- packages/inbox-widget-client/src/** (all), packages/inbox-widget-client/test/client*.ts (`client-world.ts` is the helper: fake, pages, clock), tools/build/widget.mjs, tools/build/test/widget.test.ts (`createPage`)
- `grep "contract drift:" docs/DECISIONS.md` (where TWEM-wire.md is wrong)
- packages/server/test/inbox/widget/client-contract.test.ts

## Owns

- packages/inbox-widget-client/test/attacks.test.ts; in tools/build/test/widget.test.ts added tests (`attack-globals:` stands there: it needs the built script, and `widget.mjs` cannot be imported from the package, which its typecheck refuses); repairs in packages/inbox-widget-client/** and tools/build/widget.mjs, each with a test; docs/DECISIONS.md (lines), autobuild/FINDINGS.md (only as TWEM-verify.md says)
- only for a finding that stays open: docs/security/findings.json, docs/security/findings.lock.json, one item in docs/HUMAN_TODO.md, and its row in docs/BUILD_REPORT.md by `node tools/checks/findings.mjs --report --write`

## Do not change

- packages/server/src, packages/db, apps, templates, e2e, docs/contracts; no test is loosened
- packages/inbox-widget-client/src/testing/contract-cases.ts and packages/server/test/inbox/widget/client-contract.test.ts: the contract. If one is wrong, do not edit it: say what is wrong as a finding

## The attacks (tags in the titles)

- `attack-other-origin:` the token and the visitor's words go to `baseUrl`'s origin only: tricky `baseUrl`s (user part, backslash, `//`, other scheme), a redirect, an answer that names another address
- `attack-token-visible:` the token is in no URL, error, message, status, listener argument or log line; nothing calls `console`
- `attack-storage:` a poisoned entry (long, wrong JSON, `__proto__`, line breaks for a header), another widget's or another API's entry: never sent, never crashes; only the token is ever stored
- `attack-answers:` hostile bodies: 10,000 items, wrong types, deep nesting, `__proto__` keys, dates that are none, the same id with other text, a cursor with `&` or 5,000 characters, a `retry-after` of -1 or 1e9. No crash, no unbounded growth from repeats, no tight loop
- `attack-markup:` a body with HTML comes out as the same plain text, unchanged
- `attack-two-visitors:` after a new session nothing the **server** listed before stays (the visitor's own unsent or failed words do, by rule 2 of TWEMS03), nothing of it goes into the new session by itself, and a late answer of the old session is thrown away
- `attack-flood:` in one hour of simulated failure of every kind (offline, `401` readable and not, `429`, 5xx) count the calls: none makes more than one new session without a good messages call between, nor more calls than a healthy visible client (20 lists a minute); with the list down and the session up the pauses grow
- `attack-globals:` the script adds one name, changes no built-in, and works when the page has patched `Array.prototype` or `JSON.parse` for its own use, or fails with a code
- `attack-revoked-early:` a **brand-new** session is revoked (`inbox.widget.rotateKey`, or its row) before its first good messages call. On another site the `401` is unreadable, and by TWEMS03's reading no second new session is made, so the page stays `reconnecting`, sends failing, until the renewal
  after 12 hours, `stop` and `start`, or a reload (known from autobuild/reports/TWEMS03.review.md, kept there). Judge it as an attack: who can cause it, how long it lasts, whether anything leaks, is lost or floods. Then either repair it, within `attack-flood:` (never a second new session without a good
  messages call between), or keep it. The test proves on a cross-site page what is then true: status, each send's code, the visitor's words still in the list, the number of session calls and new sessions in an hour, and how it ends. The report line `Early revocation:` says `repaired` or `kept`, the severity and why;
  kept with a severity, it is also an open finding

Also judge by reading: races between `stop`, `start`, `send` and a running poll; timers left behind; whether D1 to D11 are true of the code; duplicate logic that `main` already has (rule 15).

## Done when

- `node autobuild/steps/twem-checks.mjs code TWEMS06` exits 0: every test of the track, `attacks.test.ts` and `widget.test.ts` with all nine tags
- `pnpm build:widget` exits 0
- the report has the line `Early revocation:`
- the report has `Findings: none`, or `Findings:` and under it one line each: `- TWEM-06-<n> (<critical|high|medium|low>, <repaired|open>): <what, where, its repair and test>`; none of critical or high severity is open.
  A repaired one stands in the report only; an open one also in the files named under "Owns", as the head comment of `tools/checks/findings.mjs` says (that tool's `--closed` passes without any finding, so it proves nothing here)
- code changed outside the tests: the `Verify:` line or lines of TWEM-verify.md; else the line `Verify: not run, tests only`

## For the reviewer

Judge the nine attack tests, the judgement under `Early revocation:` and every change under `src` and `tools`. If neither changed, check only that the attacks bite.

## Out of scope

- The server's isolation and its routes (reviewed in TINB2); how a screen shows text
