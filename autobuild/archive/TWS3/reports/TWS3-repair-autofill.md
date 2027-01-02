STATUS: DONE

Repair of `e2e/site-visits.spec.ts`, red in GitHub's run 53235243851, part browser (1).

## Cause

Chromium asks `content-autofill.googleapis.com` what the fields of a form are for, on any page that has one. No page, script or server of ours does. The Chromium of the build machine does it too, but `/opt/pw-browsers/chromium` is a script in front of it that adds `AutofillServerCommunication` to `--disable-features`. So the test was green here and red on GitHub.

## The fault, seen here

Yes, exactly. `CHROMIUM_KEEP_TOP_CHROME_PAGES=1`, the variable that script documents, leaves the feature on. With it the committed test failed at line 274 with the same four entries `elsewhere content-autofill.googleapis.com:443`.

## What was changed

Only `e2e/site-visits.spec.ts`. No assertion, limit, retry or list of addresses was touched.

1. **The browser's service is off.** The feature's name was checked in this Chromium's binary. Playwright puts a test's `args` after its own switches, and Chromium obeys only the last `--disable-features`; a plain second one would have dropped Playwright's 16 names. `withoutFormHelp` starts a browser once through `chromium.launchServer`, reads the list from its command line and joins the name to it. The running browser's command line showed all 16 names and ours. Playwright already passes `--disable-background-networking`, `--disable-component-update` and `--disable-sync`; nothing more was needed.
2. **A second fault, found on the way: a race the test already had.** One of my first two runs of the pair was red on `/_s/c?for=unasked: net::ERR_ABORTED`. The visitor from the United States left after one second, whether or not the answer "not asked" had come. With the committed file and that answer delayed by 150 to 565 ms, 59 of 84 visitors had the aborted request; without a delay none of 84 had. The visitor now waits for the answer and for the second. With the same delays: 0 of 84, and the view was told in all 84.

## The planted request

In every page of a website (`packages/site/src/render/frame.tsx`) a style sheet from `https://planted.example.test`, and that host allowed in the content policy (`packages/server/src/sites/headers.ts`). Chromium ran as shipped, with the repair in place. The test was red at `expect(visitor.calls).toEqual(['where'])` with `elsewhere planted.example.test:443` and nothing else. Both files are back as they were. It was run before change 2, which does not touch these assertions.

A first plant, `<link rel="preconnect">`, left the test green: a probe showed that this Chromium under Playwright sends nothing for it, so there was nothing to see. The test cannot catch a `preconnect` or `dns-prefetch`.

## What was run

| Command | Result |
| --- | --- |
| `pnpm test:e2e e2e/site-visits.spec.ts e2e/sites.spec.ts`, final code, three times in a row | exit 0 each, 2 passed, 147 to 148 s; site-visits 1.1 min, as before |
| `CHROMIUM_FULL_AS_SHIPPED=1 pnpm test:e2e e2e/site-visits.spec.ts`, final code (none of the script's changes) | exit 0, 1 passed, 1.1 min |
| `node tools/checks/e2e-gate.mjs` | exit 0, the browser suite is whole (1 recorded exceptions) |
| `node tools/verify.mjs --only typecheck`, `--only lint` | `verify: ok` each |

Every server is stopped. `pnpm verify` was not started (brief).

Deviations: change 2 goes beyond the autofill fault. It is in the same file, and without it the pair was not green twice.

Skipped: GitHub's own way of starting the browser (`E2E_BROWSER=bundled`). Its Chromium, revision 1255, is not installed here (1243 is), and nothing may be installed. GitHub's next run shows it.
