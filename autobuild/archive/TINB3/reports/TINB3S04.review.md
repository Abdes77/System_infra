# TINB3S04 review

## Problems found and fixed

1. **`linkAllowed` could be fooled by user info and backslashes (serious, security).**
   - The builder added `:` to the characters that end the host. So `https://summitroofing.example:pw@evil.example/x` was read as host `summitroofing.example` and allowed, but a browser goes to `evil.example`. The source split only on `/?#`, so this bypass was new in this step.
   - `https://evil.example\.summitroofing.example/` was allowed in both the source and the port. Browsers read the backslash as a slash, so the real host is `evil.example`.
   - TINB3S05's output guard uses this function as its link allowlist, so both links would have reached customers.
   - **Fix** in `packages/server/src/inbox/ai/prompt/business-block.ts`: a new `linkHost` reads the host with the WHATWG `URL` parser. It refuses links that are not http(s), links with user info and links that do not parse. It still removes trailing sentence punctuation, trailing dots and `www.`. Ports still pass, as the builder intended.
   - **Test:** "reads the host of a link as a browser does (review)" in `render.test.ts`. It covers a port, trailing punctuation, user info with and without a password, a backslash, `javascript:`, `mailto:` and `ftp:`.
2. **A trade named like an `Object.prototype` property crashed every reply turn (moderate, correctness).**
   - In `placeholderPlaybook`, `BY_SLUG[slug] !== undefined` was true for `constructor`. A business whose `playbook.trade` is "constructor" got the `Object` function as its playbook document. `renderPlaybookBlock` then threw a TypeError, so every turn of that tenant failed.
   - **Fix** in `packages/server/src/inbox/ai/prompt/placeholder-playbooks.ts`: the lookup reads only own keys (`Object.hasOwn`).
   - **Test:** added to "is the built-in placeholder of the trade when the business has none" in `playbook-block.test.ts`. It covers `constructor`, `toString`, `__proto__` and `hasOwnProperty`.

Neither fix changes the rendered prompt, so the fingerprint and `RENDER_VERSION` stay as they are.

## Checked, no change needed

- **Brief items:**
  - `buildTurnPrompt` returns `{ system, messages, promptVersion }`, with messages as AI SDK `ModelMessage`s.
  - Customer text, the lead's name and member messages reach the model only in `dataText`/`dataLine` blocks of user content, never in `system`.
  - The history is cut to `conversation.historyMessages` (capped at 30 in `settings.ts`), and each incoming item carries its platform and time.
  - The turn context names the conversation and channel as the only place the reply goes (QINB.53).
  - `promptVersion` is code-level: `PROMPT_VERSION` plus 12 hex of the fingerprint of `sample.ts`, and it fits migration 3621's check.
  - Every added case the brief names is present and asserts real behaviour.
  - The guard helpers are exported under the source's names.
- **Tests:** compared with the source test files. The dropped and moved cases are named in the builder's report with the left-out part each one tests. No frozen test was touched. `settings.test.ts`, `situation.test.ts` and the rest are unchanged.
- **Reuse (rule 15):** there is no duplicate on main. The step reuses TINB3S03's `text`, `conversation`, `situation`, `hours` and `guard/money`, plus `TURN_TOOLS` and `@erp/money`.
- **Licences:** `THIRD_PARTY.md` has a row for each of the 12 ported files, and each file keeps its source header. Nothing comes from n8n or from SPEC section 4. `docs/DECISIONS.md` gained only new lines at its end.
- **Frozen contract files:** none changed by the step.
- **Minor, left as is:**
  - The AI's own earlier replies are not marked with a platform and time. This is TINB3S03's deliberate design: the model's own turns are verbatim, so it does not learn to decorate them.
  - When the history is cut so that it starts with an AI reply, `conversation.ts` adds "The conversation starts with a message from the business", which is then not strictly true. That file belongs to TINB3S03.
  - With `usePriceNorms` on, the built-in placeholder playbooks have no norms to show. The prompt still allows "the typical range from the playbook's price norms", but TINB3S05's guard allows only figures that are shown, so no unreviewed figure can be sent.

## Commands run after the fixes

- `pnpm verify`: `verify: ok in 639.6 s`, exit 0. The first run failed lint on the formatting of my new test; I formatted it and ran again.
- `pnpm test packages/server/test/inbox/ai/prompt`: 4 files, 53 tests passed, 1.82 s.
- `pnpm check:no-crm-code`: `no-crm-code ok: 964 files`.
