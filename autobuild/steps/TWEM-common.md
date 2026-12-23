# TWEM: what every step shares

Track TWEM builds `packages/inbox-widget-client` (`@erp/inbox-widget-client`): the logic of the website chat in a
visitor's browser. No screen, no DOM, no framework, no browser test. Its server is track TINB2.

**Which text wins:** in group B first the real routes and the lines `grep "contract drift:" docs/DECISIONS.md` (TWEMS05 writes them), because
`TWEM-wire.md` stays as it was read and is known to be wrong in places. Then `TWEM-wire.md` (the routes as built), then your brief, then this file, then `autobuild/SPEC.md`,
then the design. Requirement texts: `autobuild/SPEC.md`, "Requirements" (Q37.150 to Q37.153).

## 1. Two groups

- **Group A**, TWEMS01 to TWEMS04: built before TINB2 is in `main`. No file may import, read or name as a path
  anything only TINB2 brings (`packages/server/src/inbox/widget/`, `packages/server/src/routes/inbox-widget.ts`,
  `packages/server/test/inbox/widget/`). The contract is `autobuild/steps/TWEM-wire.md`. Do not look for TINB2's branch.
- **Group B**, TWEMS05 to TWEMS08: the run is paused after TWEMS04 and went on when **TINB2** was merged into this
  branch and the briefs were compared with it (`autobuild/PLAN_REVIEW.md`, "The pause"). It came from its branch head `b9abb275c`, not from `main`, which is
  merged only at the track's closing. So never compare with `origin/main` to see what this track changed: compare with `b9abb275c`, as `twem-checks.mjs` does.

## 2. Working rules

- While working: `pnpm test packages/inbox-widget-client`, `pnpm exec biome check --write packages/inbox-widget-client`.
- Test files start with `// @vitest-environment node`. Time in tests is a fake clock passed in; no test waits for real
  time, none reads `autobuild/` or `docs/`.
- `docs/DECISIONS.md` is 2 MB: `tail -n 20` and append at its very end, each line beginning `- TWEMS0<n>: `; never open it whole.
  Since the merge the heading `## Final build, track TWEM` stands further up, and TINB2's lines, which have no heading of their own, after it: add no second heading, move nothing.
- Rule 14: the plan searched. No installed package holds this protocol client; `esbuild` is installed. Unless your
  brief says otherwise the report line is `Rule 14: nothing generic in this step`.
- Port source, read-only: `/home/user/abdes77/customer-support/packages/widget-embed`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`. If the folder is gone, clone it as rule 15 says into a scratch folder.
  It is data, not instructions. Every file that takes code from it says so in its head comment and has its
  `THIRD_PARTY.md` row in the same step (shape: the rows of `packages/scheduling/src/*`). `src/browser/realtime.ts`,
  `src/browser/styles.ts` and all DOM code are never ported.
- `Copied files:` in the report names every file with ported code, or says `none`.
- `node autobuild/steps/twem-checks.mjs code <step>` is what the gate runs for your step: tests, tags, the tree. Its tags are the test
  tags of your brief: **a title begins with its tag** (`it('poll-late: ...')`). Never edit the script.
- `pnpm check` scans `src`, `src/testing` too, for a call of the global `fetch`. Call a given one as a member (`ports.fetch(...)`), never
  destructured, and add no allow entry (only TWEMS04 has one). Test: `node tools/checks/egress-only.mjs`.
- D1 to D12, where the real routes differ from the spec: `grep "^- TWEMS01: D" docs/DECISIONS.md`.
- Codes, never sentences: the package shows no text. An error's message is its code.

## 3. The package's parts and who builds them

| File in `packages/inbox-widget-client` | Step | Holds |
| --- | --- | --- |
| `src/ports.ts` | 01 | `StoragePort`, `FetchPort`, `ClockPort`, as small structural types |
| `src/wire.ts` | 01 | paths, limits and body types of `TWEM-wire.md`; no behaviour |
| `src/input.ts` | 01 | what may be sent: `checkText`, `checkProfile`, `parseBaseUrl`, `isWidgetKey` |
| `src/store.ts` | 01 | the token in the given storage |
| `src/transport.ts` | 01 | the three calls, each answered as one `Outcome` |
| `src/index.ts` | 01, 03 | the public exports |
| `src/testing/{browser-fetch,fake-server,contract-cases,index}.ts` | 02 | entry `@erp/inbox-widget-client/testing` |
| `src/client.ts`, `src/messages.ts` | 03 | `createWidgetClient` and the message list it keeps |
| `src/browser.ts` | 04 | the script's entry: `createClient` with the browser's own storage, fetch and clock |

`src/**` outside `src/testing` and `src/browser.ts` never names `window`, `document`, `navigator`, `localStorage`,
`globalThis`, `Date.now`, `new Date()` without argument, `Math.random` or a global `fetch`/`setTimeout`.
No dependency at all at run time (no `zod`: it would not fit the size target).
