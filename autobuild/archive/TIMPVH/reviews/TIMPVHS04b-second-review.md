# TIMPVHS04b, second independent review (isolation)

Commit ec046647c1, read in the frozen copy `/tmp/claude-0/s/907884968384/scratchpad/s04b-tree` (the three source files are byte-equal to the commit). No suite, database or server was run. Every run below is a pure node script in `/tmp/claude-0/s/907884968384/scratchpad/s04b-try/`; the gate's code is used as it stands (`replace.ts`, `check.ts`, `hosts.ts`, `types.ts` imported from the frozen tree; the functions of `request.ts` and `holds` of `flow.ts` cut out by line number, nothing rewritten).

## Verdict

**Not sound as it stands: one finding blocks (F1), one should be repaired in this step (F2).** The refusal of `{{` and `{secret:`, the definition checks, the order of names, the missing value and the new matcher's results all held. What did not hold is the promise "always cleaned": a tenant that types its own secret can make the cleaning itself give the platform's value away.

## Findings, worst first

### F1. High (for a connector that writes the value into a URL, or whose vendor repeats it): a tenant's own secret that overlaps the value by one character makes the gate and the cleaning show the rest

- **Lines.** `packages/server/src/connectors/call.ts:550` (the platform's value and the tenant's own secret go to the gate in one map), `:552-554` (one cleaning pass for the platform's values together with values a tenant chose: `cleanSecrets(own)`, `kept`). In the gate, unchanged by this commit but until now only ever fed one tenant's own values: `packages/egress/src/request.ts:682-702` (`nextHopUrl`, `'exact'`), `:164-177` (`scrubOf`), `:645-657` (the answer), and `packages/egress/src/replace.ts:131-137` (`if (exact) continue;` leaves the occurrence that ends later standing; `'merge'` replaces the whole stretch from the earlier start).
- **How.** A connector with fixed hosts, a secret the tenant types (`token`, the step's own `fixed()` shape) and an operation that names the platform's value in the path (the step's own `in_path`). The tenant stores as its token the character before the value and a guess of its first character: `/P`.
  - *With a redirect followed* (`policy.maxRedirects >= 1`, the step's own `hop`): the vendor's front end answers `307 Location: /of/<value>/items/`. `nextHopUrl` finds `/P` first, then the value, which reaches into it, and in `'exact'` mode skips the value. The next hop's URL is `/of{{secret:token}}lanted-App+Key-04b.Zz9/items/`. `scrubOf` and `cleanCall` look for whole forms only, so that path is written to `tenant.connector_calls.path`, which `connections.calls` shows the tenant (`store.ts:845-883`). At most one try per character of the alphabet, then the whole value.
  - *Without a redirect*: any answer that repeats the value beside a known character (`no route /of/<value>/items`) comes back as `/of[secret]/items` for a right guess and `/of/[secret]/items` for a wrong one. That is the value, one character per about 40 calls (939 for 23 characters in the run).
- **Proof.** `node overlap.mjs`:
  ```
  the value                          Planted-App+Key-04b.Zz9
  own token = its real one           {"sentPath":"/of/Planted-App+Key-04b.Zz9/items/","record":"/of/{{secret:appKey}}/items/","body":"{\"error\":\"no route /of/[secret]/items/\"}"}
  own token = "/P" (try 16)           {"sentPath":"/of/Planted-App+Key-04b.Zz9/items/","record":"/of{{secret:token}}lanted-App+Key-04b.Zz9/items/", ...}
  read from the call record           Planted-App+Key-04b.Zz9 = the value
  read from answers, no redirect      Planted-App+Key-04b.Zz9 = the value, after 939 calls
  ```
- **What it needs, said plainly.** A secret the tenant types that is sent in the same request; and the value in a text the gate or the cleaning rewrites: a `Location` (so the value in the URL path and a redirect that is followed) or an answer that repeats it. A connector that sends the value in a header only, to a vendor that never repeats it, is not reached. No connector has `platformSecrets` yet; `defineConnector` and the comment at `registry.ts:244-258` allow every shape above, and the tests use each piece (never together).
- **Smallest repair.** The lasting one is in the gate, which this step may not change, so it needs a step of its own: values named by the caller get a pass of their own, first, in the answer, in `scrubOf` and in `nextHopUrl`; and `'exact'` never leaves a part of a key (refuse the hop when two values overlap). In this step's own files, until then: (1) for a connector with `platformSecrets` the policy gets `maxRedirects: 0` (`call.ts:640-645`); (2) a built `req.url` that names a platform value is refused, so the value is sent in headers only (ServiceTitan's `ST-App-Key` needs no more); (3) `secretsOf` cleans the platform's values in a pass of their own before `clean`. Write the rest (a vendor that repeats a header value, with a tenant-typed secret in the same request) into the comment at `platformSecrets` as a known limit.
- **Test.** `fixed()` with an operation `in_path` and `maxRedirects: 1`; own token `/` plus each first character; the vendor answers 307 with the path and a slash, then 404 naming the path. No call record, answer or detail holds any 6 characters of the value, and the answers for a right and a wrong guess are equal.

### F2. Medium (the one thread; needs a hostile token answer): the new matcher takes 0.2 to 1.0 s on an answer within the limits, the old one 2 to 80 ms, and the 200 ms test never enters the matcher

- **Lines.** `packages/server/src/connectors/oauth/flow.ts:541-572` (`holds`), called from `:610-619`; test `packages/server/test/connectors/account.test.ts:1606-1629`.
- **How.** `readTokenAnswer` allows a `scope` of 4,096 characters (`flow.ts:479-481`), so one scope of 4,096 and tokens of 2,047 are inside the limits. All starts stay alive to the last byte: about 4 million steps for each value. The comment's bound (product of the lengths) is right; the product is the problem.
- **Proof.** `node cost-src.mjs` (the committed lines, two passes):
  ```
  scope a*4096; 3 values a*2047+x (tokens of the vendor alone)       216 ms / 336 ms
  scope a*4096; 6 values a*2047+x                                    343 ms / 675 ms
  scope (+a)*2048; 6 values (a )*1023+x                              378 ms / 1007 ms
  scope (%25)*1365; 6 values %*682+x                                 446 ms / 380 ms
  the test: 2,048 scopes a; values of 8,000 and more                   1 ms / 2 ms
  ```
  `node cost-old.mjs`: the old `repeats` on the same shapes 1 to 81 ms. `node k13.mjs`: the three shapes of the test reach `readByte` 0 times (every value is longer than every text, so `holds` returns at `:542`); any slower matcher passes it.
- **Smallest repair.** A budget of steps for one answer (count in `reach`, for example 2,000,000, about 20 ms); over it the answer is treated as repeating a value: no scopes, or `oauth_vendor_error`. That is the safe side and keeps the matcher as it is.
- **Test.** The five shapes above under 200 ms, each with its expected scopes; keep the present three.

### F3. Low: `%2B` for the space of a value is no longer found (the old matcher found it)

- **Lines.** `flow.ts:524-533` (`readByte`: `+` counts as a space only when written plain).
- **Proof.** `node direct.mjs`: `["a%2Bb","a b"]` old true, new false. `node fuzz.mjs` (5.9 million pairs against the old matcher): 9 old-only hits, all this class or a `%0a` at the end that the old `trim()` dropped; 3,476 new-only hits, all on the safe side (the `%` encoded again, a `%` in the value, `+` beside a space, a start inside the hex digits of an encoding).
- **Smallest repair.** In the loop of `readByte`: `if (code === byte || (byte === SPACE && code === PLUS)) end(pair + 2);`. **Test:** `cleanScopes(['read', 'ab%2Bc1234'], { secret: 'ab c1234' })` is `[]`.

### F4. Low: a platform value has no least length

- **Lines.** `registry.ts:179-188` (anything not blank counts), `call.ts:552-554` (cleaned from every answer and record path, always).
- **How.** A value of one to three characters (a stand-in left in a staging variable) is replaced wherever it stands in any answer and any record path: answers are garbled, and a tenant reads the value off the `[secret]` marks of its own texts. In `cleanTokenAnswer` such a value drops only a scope that is exactly it, which is right.
- **Smallest repair.** In `platformValues`, a value under 8 characters (`SHORT_SECRET`) is not `complete`: `oauth_not_configured`. **Test:** V02 with `'abc'`.

### F5. Low (a limit to name, as old as `cleanFormsOf`, new for a value of every tenant): forms the answer cleaning does not know

- **Lines.** `call.ts:552` with `:161-172`.
- **Proof.** `node forms.mjs`, the test's own key `Planted/App+Key-04b.Zz9`: cleaned plain and as `encodeURIComponent`; not cleaned as `Planted%2fApp%2bKey-04b.Zz9` (small hex, .NET `HttpUtility.UrlEncode`), form-encoded (`%7E`, `%28`, `+`), `\u002B` in a raw body, HTML entities, capitals, base64. The token side (`holds`) knows all percent forms; the answer side does not.
- **Smallest repair.** Beside the small letters at `call.ts:552`, add the small-hex and the form-encoded form; or say at `platformSecrets` that a value is made of `A-Za-z0-9._-` (then only capitals and base64 are left) and let `platformValues` hold it to that.

## Mutants the tests let live

| Mutant | Why it lives | Proof |
|---|---|---|
| `registry.ts:201` without the tab: `/[\r\n]/g` | The only text with a tab, `'{\t{sec\nret:appKey}}'`, still holds `{secret:` once the line end is gone. With the mutant `'{\t{sec\tret:appKey}}'` passes and `new URL().href` makes `?q={{secret:appKey}}` of it. Add that text to `NAMING`. | `node mutants.mjs` |
| any slower `holds` | the timing test reaches it 0 times (F2) | `node k13.mjs` |
| `flow.ts:570`, the last `passSpaces()` removed | no short value is followed by `+` or `%20` in any assertion; `abc/ef7+` then stays | `node m-holds.mjs` (244 assertions of both K13 tests, transcribed) |
| `flow.ts:528-532`, only one `%25` before the pair | `%252541` is not tried; more than the brief asks, so harmless | `node m-holds.mjs` |
| `call.ts:493`, `platformOf` left out at the second `prepare` | the test at `account.test.ts:1426-1438` is answered `secrets_unavailable` by the token store before it; harmless today, since a refresh always leaves a box sealed for the settings | trace |
| `call.ts:550`, `own` and `platform` in the other order | equal: the definition refuses a shared name (`registry.ts:362-363`) | trace |

Killed, by trace of the test texts: the class without `\r` or `\n`, only `{{`, only `{secret:`, no member names, no nested values, no `trim()`, `complete` always true, `derived` last, no small letters in `ours`, no platform values in `cleanTokenAnswer`, each refusal of `platformSecretsIssue`.

## What held

- **A tenant names no value.** `node names.mjs`: 41 million texts around `{ { secret: appKey } }` with tabs, line ends, other white space and control characters, look-alike braces and percent forms between the parts. None that `namesGateValue` passes becomes a placeholder as built in a path, a query or a header, through `new URL().href`, the `search` and `pathname` setters, or `trim()`. Only `decodeURIComponent` and `normalize('NFKC')` (full-width and small braces) make one; the comment at `registry.ts:251-256` forbids decoding and should name normalising too. The gate fills placeholders on the raw text in one pass (`request.ts:315`, `:555`), so a stored secret, a derived secret or the access token that holds a placeholder goes out as text; a `Location` has its braces escaped (`:683`).
- **Every text that reaches `build` is looked at**: settings and input with member names, by a list of its own (no depth limit), the very objects `build` gets (`call.ts:493`, `:610-613`), again after a refresh. `idempotencyKey` is set by four of the nine callers, each time from ids the server made (a step run, a job, a message part). A workflow input is built with own members, `__proto__` too (`workflows/steps/callConnector.ts:67-80`); `Object.entries` sees a `__proto__` member of parsed JSON. `op.build` has one caller.
- **Names and hosts.** `__proto__` is no name (`PLATFORM_NAME`); `constructor` is an own member all the way (`Object.fromEntries`, spread, `Object.hasOwn` in the gate). A declared name, the four OAuth names, the client's two variables, `label`, `fromSetting`, an empty map and a non-map are refused. A row whose `host` column was changed sends nothing outside the connector's hosts: the policy is made from the definition (`policyFor`), and the gate checks the host before it fills anything.
- **Missing or blank**: `oauth_not_configured` before the refresh and before `build`; not looked for in a token answer.
- **The connector's own code** gets `view`, the input and `own` only; `platform` is read at `call.ts:550-552` and nowhere else. The lists map fields by name.
- **The matcher does what its comment says.** `node ref.mjs`: 7.8 million pairs against a regular expression built from the description, 0 differences. Against the old one: F3 is the only class of misses.
- **Connectors without `platformSecrets`**: `platformOf` answers `{}` first, the map and the cleaning are then what they were; `settingIssues` asks nothing more. For them only the scope matcher changed (F2, F3).

## Not done

No test, type check or lint was run (by instruction). The claims about tests are from reading them and from the transcribed assertions.

## Script `cost-src.mjs`

```js
// The matcher as it stands in the commit (lines cut from oauth/flow.ts, types stripped by node), on the hostile shapes.
import { holds } from './holds-src.ts';
const ms = (f) => { const s = performance.now(); f(); return Math.round(performance.now() - s); };
const run = (name, scopes, texts) => {
  const values = texts.map((v) => ({ bytes: Buffer.from(v, 'utf8'), short: v.length < 8, spaced: v.includes(' ') }));
  const took = ms(() => {
    const joined = Buffer.from(scopes.join(' '), 'utf8');
    if (values.some((v) => v.spaced && holds(joined, v.bytes, false))) return;
    scopes.filter((s) => { const b = Buffer.from(s, 'utf8'); return !values.some((v) => holds(b, v.bytes, v.short)); });
  });
  console.log(name.padEnd(64), String(took).padStart(5), 'ms');
};
const six = (make) => ['b', 'c', 'd', 'e', 'f', 'g'].map(make);
const three = (make) => ['b', 'c', 'd'].map(make);
for (let pass = 0; pass < 2; pass++) {
  run('scope a*4096; 3 values a*2047+x (tokens of the vendor alone)', ['a'.repeat(4096)], three((x) => 'a'.repeat(2047) + x));
  run('scope a*4096; 6 values a*2047+x', ['a'.repeat(4096)], six((x) => 'a'.repeat(2047) + x));
  run('scope (+a)*2048; 3 values (a )*1023+x', ['+a'.repeat(2048)], three((x) => 'a '.repeat(1023) + x));
  run('scope (+a)*2048; 6 values (a )*1023+x', ['+a'.repeat(2048)], six((x) => 'a '.repeat(1023) + x));
  run('scope (%25)*1365; 6 values %*682+x', ['%25'.repeat(1365)], six((x) => '%'.repeat(682) + x));
  run('the test: 2,048 scopes a; values of 8,000 and more', Array.from({ length: 2048 }, () => 'a'), six((x) => '\u00e9'.repeat(8000) + x));
}
```
