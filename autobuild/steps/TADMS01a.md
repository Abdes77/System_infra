# TADMS01a · What TikTok's pages say about transfers, balances and closing

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1212. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1212`.
- Beside: TADMS06a

## Outcome

It is written down, with page and date, what the four paths of Q41.1212 send and answer, and which types of transaction are
transfers between our Business Center and an account, so that TADMS07 only has to build it.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.14 8`
- with `req`: Q41.1212, Q41.1206
- autobuild/SPEC.md, the rows on TikTok of "The vendors' rules this track rests on"
- `git show origin/claude/final-build-tadt:docs/research/advertising-wire-tiktok.md`, "Paths this package does not have" and the
  sections manager.readBalance and manager.moveBalance (read only; it comes to `main` with TADT)
- the pages `https://business-api.tiktok.com/portal/docs?id=` 1792849810925569, 1739939106470913, 1752349244331009,
  1883256234796033, 1739939095321601 (documentation only, no call of the interface; try each, and quote the error of one that fails)

## Owns

- `docs/research/advertising-managed-tiktok.md`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Sections: "Transactions" (every value of `transaction_type` with what the page says; **transfer**, **not a transfer** or **not
  said** for each; the sign, and how tax stands in `amount`, `subtotal`, `tax_amount`; the zone of the times; whether money that
  comes back by itself at a closing or a suspension is listed, and as what), "Room for a transfer" (`min_transferable_amount`,
  `transferable_amount`, how they are asked for), "Closing", "Trades". Each with `Page:`, `Read:` (date) and `Confirmed: yes` or
  `no`.
- For each path one request and one or two answers as JSON, built from the page's own example, for the fixtures of TADMS07.
- What TADT's document already says is pointed to, not copied. When a page cannot be reached, say so, take TADT's words and mark
  `Confirmed: no`.
- A type of which the page does not say what it is, is no transfer for us: its entries get `transfer: false` (contract section 6,
  point 14), lead to a look by staff and are never matched by amount.

## Done when

- every type of the list has its verdict and its sentence from the page
- the four paths have request and answer examples
- the report has `Not confirmed:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS01a`
  exit 0; the report has the lines `Rule 14:`, `Not confirmed:`. **In a worktree (contract section 3) you do not run `save`**: the
  orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS01a --report` when your work is joined. Only when you are told
  to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS01a` yourself, last, and copy its line
  `Verify: exit 0 in <s> s`

## Out of scope

- Code and fixture files (TADMS07).

## Review

By an agent that did not see the work, on Opus at high effort. Read the pages yourself for three types and for the sign of `amount`.
An entry counted as a transfer that is none would hide money. A reviewer does not run the full `pnpm verify` (contract section 1).
