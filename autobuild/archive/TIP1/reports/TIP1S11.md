STATUS: DONE

Got through: one fault of TIP1S03, found by an independent reading that the orchestrator passed on, repaired in `src/sections/address.ts`. A scheme or `//` behind a sign inside a word was no address, so these answered `[]` in `name`, `description`, `ai.about`, an option's label and a word's form: `[x](javascript:alert(1))`, `[Ring](tel:+46701234567)`, `[x](data:text/html,hi)`, `[x](//intranet/x)`, `[x](mailto:info)`, `href=javascript:alert(1)`, `href="javascript:alert(1)"`, `x,javascript:alert(1)`, `[a](\\srv\x)`. Repair: the words are judged split at white space as before and also split at brackets, quotation marks, `<`, `>`, `=`, `,`, `;`, `|`, braces and the backtick. Both splits are kept, so nothing refused before is accepted (`data:,x` and `tel:(070)` need the first and are cases now). `SPACE` and the mailbox rule are unchanged. Cases: the texts above in `test/address.test.ts` (refused; ordinary texts stay good; every earlier text keeps its answer; the linear-work test has long texts of these signs), and these signs among the pieces of the `shortcut:` test in `test/sections.test.ts`. The three packs and the sample still answer `[]`.
All 40 attempts of the list got their answer from the check on the first run; none of them got through.

Other code: where the rules give another code than the author of an attempt might expect.
- A filter object in `publicFields`: `format`, not `not_public`.
- `=1+1` as `measureUnit`: `format`.
- A percentage given as a number: `format`.
- A field of type `reference` or `user`: `field_type` alone; `targetTypeId` is `unknown_member` beside it.
- Every refused `url` (no encryption, identifier, placeholder, user and password, port, IP address, fragment): `address_not_allowed`, not `format` or `pattern`.
- A section `market`: `unknown_section`, not `module_needs_consent`.
- `features` at the root: `unknown_member`, and `address_not_allowed` at its entry `units.core`; `units.core` as a module: `unknown_module` and `address_not_allowed`.
- `records.read` in `grants` or `permissions`, `crm.sales` in `roles`: `address_not_allowed` beside `unknown_member`.
- A purpose nobody defined: `unknown_member`; an amount without a currency: `missing_member`.

Done when:
1. `attempts.test.ts` passes, 40 titles `attempt:` and 7 `list:`, nothing skipped. Command: the step's vitest check over `packages/industry-packs/`; output: `884 tests passed, every label counted` (it asks `attempt:#40`, `list:#6`).
2. `src/index.ts` is unchanged (`git diff --quiet packages/industry-packs/src/index.ts` exits 0) and the browser bundle check (esbuild, then `! grep -q attempts`) passes.
3. The lines `Got through:` and `Other code:` are above.
4. `pnpm verify` exit 0: `Test Files  2663 passed | 34 skipped (2697)`, `verify: ok in 3210.1 s`, `TIP1S11 verify exit 0` (the skipped files are not of this package).

The step's checks for typecheck, lint and `pnpm check` passed too.

Verify: exit 0
Verify time: 3210 s

A first full verify was started before the repair and stopped by me on the orchestrator's message, a few minutes in (only the process tree I started; its log shows `SIGTERM, stopping every phase`). It does not count as one of the two runs. The run above is the only complete one.

Deviations:
- Beyond the brief's files: the repair in `src/sections/address.ts` with cases in `test/address.test.ts` and `test/sections.test.ts` (allowed for an attempt that gets through).
- Seven `list:` cases instead of six: one more makes each change that is not marked `prepares` alone after the preparing ones and asks for a refusal.
- `{identifier}` and `{price}` stand in one address; eight attempts hold two or three changes of one kind, so that the list is exactly 40.

Skipped: none.

Rule 14: nothing generic, no search.

For the chain session:
- Accepted and known, not repaired: one-letter hosts with a two-letter ending without a path (`t.me`); other schemes (`sftp:`, `sip:`, `intent:`) and encoded dots; an identifier in the host of a link; personal data or a tracker's name in the query of a link; code-like text (`<script>`, `=1+1`, `{{x}}`) in names and `ai.about`, which are only ever shown as text; Unicode tag characters (U+E0000 to U+E007F) in `ai.about`, which can hide an instruction to the model. The step that lets a company write packs, or gives `ai.about` to a model, has to judge these.
