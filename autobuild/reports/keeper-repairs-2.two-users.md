# Keeper repairs 2, item F: two people, one browser (orders 305, 325, 387, 388, 396, 417)

**History.** Keeper's repairs 4 (pull request 216) repaired this and brought its own `e2e/two-users.spec.ts`, which stands in place of
this batch's. The two patches in `autobuild/wip` belong to the state before that repair.

Not repaired here, by the keeper's decision. The repair is split: the runtime's cache goes to a keeper's batch with a review on
the stronger model; the shell's part (reading `me.get` at the focus of the window, a signal between tabs) goes to TUI01 (order 88).
`e2e/two-users.spec.ts` (7 tests, green) holds what is right today.

## What is right today

- The server answers the first tab with the second person's rows and hidden fields as soon as the cookie changed; in no run did an
  answer hold a row or an amount the second person may not read.
- With **another role** the runtime empties its cache as soon as it reads the second person's `me.get`.
- Once **the shell** knows the second person, nothing of the first is shown or held, with either role: the runtime is mounted under
  the key `<tenant id> <user id>` (`apps/client/src/views/shell.tsx`, line 190).

## What is wrong: the same role

Between the moment the runtime reads the second person's `me.get` and the moment the shell reads it, the runtime serves what it holds
for the first person. A list the first person had opened shows their row for 15 to 60 ms (once 260 ms), until the server's answer for
the second person replaces it; the entries themselves stay in memory for up to 30 s, with the change feed up to 300 s.
Reach: rows the first person may read and the second may not under a rule like "own records only". A field hidden from the
role is not involved, since both have the same role.

| Where | File and line | What |
| --- | --- | --- |
| decides to empty the cache | `packages/runtime/src/data/RuntimeDataProvider.tsx`, 1281 to 1294 | compares tenant and `permissionsVersion`, not the user; the version comes from the roles, so it is equal for two people of one role |
| empties it | `packages/runtime/src/data/cache.ts`, `clearClient` | |
| builds the keys | `packages/runtime/src/data/keys.ts` (`typeKey`, `listKey`, `recordKey`, `totalsKey` and the others) | tenant, type and query; no user |
| the shell reads `me.get` | `apps/client/src/views/shell.tsx`, `useMe`; `beforeLoad` of the router | its focus trigger is off (`refetchOnWindowFocus: false`, `apps/client/src/api.ts`) |

When each of the two learns (measured on the tab's clock):

| Trigger | Runtime | Shell |
| --- | --- | --- |
| poll without the feed | 30 s | 28.7 to 30.0 s |
| focus of the window, without the feed | 0.25 to 0.5 s | never |
| a page opens | about 0.1 s | only when its answer is older than 30 s |
| the feed, another role | the next answer: 15 s after input, else 60 s | the same |
| the feed, the same role | poll of 300 s | 298.5 to 299.7 s |

## To see it

1. Two members of one workspace with one role whose read rule is "own records only"; one record each; a list page over the type.
2. In one browser: tab 1 as the first person, open the list. Tab 2: sign in as the second person.
3. Back to tab 1 (its window gets the focus), then within 30 s open another page and the list again. The first person's row stands
   there for a moment, under the first person's name in the user menu, before the second person's list replaces it.

## Faults planted in the green tests

- A constant key in `shell.tsx` and one query client for every page: 5 of 7 red.
- The same, and no emptying at a new `permissionsVersion`: 7 of 7 red.

## An unsent change of the first person (order 396)

Read in the code, not run. A change made while the browser is offline is paused by the query client and sent when the connection
returns, by then perhaps under the second person's session. The pages of `apps/client` use that default. One line changes all of
them: `defaultOptions.mutations.networkMode: 'always'` in the `QueryClient` of `apps/client/src/api.ts`; a change without a
connection then fails at once and the person sees it. It belongs to the repair, with a test: the first person saves offline, the
second signs in, the connection returns, nothing is sent.

## Two tests that are red today

They are patches and not part of the suite, because a red test is never committed. `e2e/two-users.spec.ts` stays as in dadc5a4ad.

| Patch in `autobuild/wip` | What it shows | Runs |
| --- | --- | --- |
| `two-users-same-role.patch` | client app, same role: after the focus of the window the runtime knows the second person and still holds the first one's deal | red 2 of 2 |
| `two-users-console.patch` | staff console, owner then support: the tab knows the role `support` and still holds the list of staff, which support may not read | red 2 of 2 |

In the console the held list was not shown: going back to the page gave "You do not have access to manage staff." and no staff row,
watched for 3 s in 2 of 2 runs. Other console pages were not tried.
