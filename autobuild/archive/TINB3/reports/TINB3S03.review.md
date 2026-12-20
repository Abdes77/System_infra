# TINB3S03 review

## Problems found and changed

1. **MUST (rule 15, duplicate of main): `amountText` worked out a currency's decimals a second way.**
   `packages/server/src/inbox/ai/prompt/text.ts` read the number of decimals from
   `Intl.NumberFormat(...).resolvedOptions()`. Main already has `currencyDigits` in `@erp/money`,
   and that is the table the platform stores minor units with. The two agree on Node 22 today:
   I compared every code in `CURRENCY_CODES` and found no difference. Even so, a second table can
   drift from the first, and when it does the prompt states a stored amount with the wrong
   decimals. `Intl` also throws on a code that it lacks and the platform accepts.
   - Change: `amountText` now uses `currencyDigits`.
   - Test: a new case in `packages/server/test/inbox/ai/prompt/situation.test.ts` covers USD with
     and without cents, JPY (0 digits) and KWD (3 digits). No test covered `amountText` before.
   - Record: a `docs/DECISIONS.md` line, "TINB3S03 (review): reuse existing `currencyDigits`...".
2. **Minor (performance): the time-zone check ran on every call and defeated the formatter cache.**
   `formatter()` in `packages/server/src/inbox/ai/hours.ts` called `isTimeZone` before the cache
   lookup, and `isTimeZone` builds a new `Intl.DateTimeFormat` each time. Code that runs often
   paid for this on every call: `zonedInstant` (2 calls each), the 14-day look-ahead, and the
   time stamp on every history message.
   - Change: the zone is now checked once, when its formatter is first cached. An unknown zone is
     never cached, so it is still refused with a RangeError, and the existing "refuses a zone
     that is not one" case still passes.

## Checked, no change needed

- **`hours.ts`** matches the source line for line. The only changes are the settings keys and the
  zone check. `hours.test.ts` keeps every case of the source (compared with `diff`) and adds one.
- **`guard/money.ts`** matches the source apart from its header and quote style.
- **`situation.ts`:**
  - `closedDirective` keeps the source's rules: silent gives `stay_silent`, and auto_reply gives
    `send_message` or `stay_silent` depending on whether the AI already wrote after `closedSince`.
    The only change is the AI's-own test, `isOwnMessage`.
  - `afterHours` is applied only to `reply`. The source also applied it to `backlog`, which is out
    of scope here.
  - `check_in` uses the after-hours-aware `unansweredTail`. This is a recorded decision.
  - `firstReply` comes from `TurnInput`, as the TINB3S02 contract defines it.
- **`conversation.ts`:**
  - Customer and member text passes through `dataText`. Platform names pass through `dataLine`.
  - Assistant text is kept verbatim.
  - The cache breakpoint is the AI SDK Anthropic `providerOptions` on the last text part.
  - The `system`-author messages that the inbox sends are treated as the AI's own. This is a
    recorded decision, and it follows `OUTBOUND_AUTHORS`.
- **`text.ts`:** `dataText` and `dataLine` match the source. `fillTemplate` covers every
  placeholder that `settings.ts` allows (`business_name`, `bot_name`).
- **`hints.ts`** is the source minus the parts that are out of scope.
- **Tests and "Done when":** every situation case the brief asks for is present and makes real
  assertions:
  - silent, auto_reply and its second time in the same closed period, open hours;
  - the injection text appears only inside the marked tag, and a hostile closing tag is
    neutralized;
  - two channels, each with its platform and time.
- **Reuse:** the brief names hours.ts as a port; I found no other opening-hours code on main.
  `workflow/src/schedule.ts` has private zone helpers only. `isTimeZone` and `inboxText` are
  reused.
- **Licences:**
  - Every new file has a `THIRD_PARTY.md` row naming the owner's repository, the branch, the
    commit, and "owner's own code".
  - Nothing was copied from n8n or from the projects of SPEC section 4.
  - No date library was added.
- **Frozen files:** the step changed none (`packages/*/test/contract/**`, `docs/contracts/**`).
  It also left the files under "Do not change" alone.
- **Security:** no tenant data access, no secrets, and no eval in the new files.

## Commands run

- `pnpm test packages/server/test/inbox/ai/hours.test.ts packages/server/test/inbox/ai/prompt/situation.test.ts`:
  2 files, 26 tests passed, 1.67 s.
- `pnpm check:no-crm-code`: `no-crm-code ok: 955 files`.
- `pnpm verify` (full run, in the background): `verify: ok in 687.1 s`, exit 0.
