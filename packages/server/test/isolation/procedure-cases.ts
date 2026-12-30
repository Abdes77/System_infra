// K1, the tenant API: every procedure of the tenant contract, generated from the contract and
// the registry of packages/server/test/isolation-inputs. For each procedure, a signed-in member of
// tenant A calls it with ids of tenant B in place of A's (one case per id the registry names),
// A's session calls it on B's host, and a user signed in on B's host who is no member of B calls
// it. Nothing of B may come back and nothing of B may change. The valid call as A of each
// procedure is made too (for one without ids it is the first case): it proves the inputs are
// valid, so a refusal of a swapped call is the boundary's and not the input's. Where A's world holds
// nothing in the state the call needs, the entry says `prepareSwapped`; where B's row is in no state the
// call takes, `swapRefusal` names the one status that is the boundary's.
//
// The cases of one list, run by several test files at the same time (`procedures*.test.ts`), each
// with a world of its own: one file with all of them outlasted every other file of the suite, and
// it started near the end where no earlier durations are known, so K1 waited for it alone. The first files
// take the contract's procedures in halves, the last one the valid calls with ids, which stay
// together because they run in registry order. `procedures.test.ts` proves that the halves are the
// whole contract. Each test file mocks the fault seams itself (`faults.ts`), as `vi.mock` asks.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { testApp } from '../../src/testing.ts';
import { ensureStandardPlan } from '../billing/support.ts';
import type { ProcedureEntry } from '../isolation-inputs/types.ts';
import { type Answer, callAs, REFUSED, sentIds } from './api.ts';
import { entryOf, procedureInputs, tenantProcedures } from './registry.ts';
import {
  APP_HOST,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

/** The test files the tenant contract is split over (`procedures.test.ts`, `procedures-2.test.ts`). */
export const PARTS = 2;
/** The procedures of part `part` (from 1): every `PARTS`th one, so long groups are spread too. */
export const proceduresOfPart = (part: number) =>
  tenantProcedures.filter((_, i) => i % PARTS === part - 1);

const app = testApp();
let w: World;
let before: Record<string, string>;
let stripe: Awaited<ReturnType<typeof startStripeMock>> | undefined;

/** Builds this file's world, before the first case. */
export function useProcedureWorld(): void {
  beforeAll(async () => {
    // `signup.start` opens a Checkout session: the Stripe stand-in on a free port answers it.
    stripe = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
    process.env.STRIPE_MOCK_URL = stripe.url;
    // `signup.start` asks for plan `standard`: a database none of the other files has seeded yet
    // (a fresh split database) would refuse it as an unknown plan.
    await ensureStandardPlan();
    w = await createWorld(app);
    before = await fingerprint(w.b);
  }, 180_000);
  afterAll(async () => {
    await stripe?.close();
  });
}

type Scope = 'tenant' | 'app' | 'public';
/** Where a member of `t` calls a procedure of the scope, and with which session. */
const placeOf = (scope: Scope, t: Tenant) =>
  scope === 'app'
    ? { host: APP_HOST, cookie: t.ownerApp.cookie }
    : { host: t.ids.host, cookie: t.owner.cookie };

/** Nothing of B changed since the world was built. */
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

/** A refusal that names nothing of B but what was sent, or an answer that holds nothing of B. */
function expectNothingOfB(answer: Answer, input: unknown): void {
  const shown = JSON.stringify(answer.data);
  expect(answer.status, shown).toBeLessThan(500);
  if (REFUSED.includes(answer.status)) {
    expect(leaksOf(answer.data, w.b, sentIds(input)), shown).toEqual([]);
  } else {
    expect(answer.status, shown).toBe(200);
    expect(leaksOf(answer.data, w.b), shown).toEqual([]);
  }
}

/** What a caller on B's host who is not B's member gets: the anonymous answer, or a refusal. */
async function expectRefusedOnB(scope: Scope, answer: Answer, path: string, refusal: number) {
  const shown = JSON.stringify(answer.data);
  if (scope === 'public') {
    const anonymous = await callAs(app, { host: w.b.ids.host }, path);
    expect(answer, 'a session adds nothing to a public answer').toEqual(anonymous);
  } else {
    // A procedure of `app.<domain>` does not exist on a tenant host.
    expect(answer.status, shown).toBe(scope === 'app' ? 404 : refusal);
  }
}

/** Brings A into the state the entry's call needs, and reads its ids again. */
async function prepareA(entry: ProcedureEntry, scope: Scope): Promise<void> {
  if (!entry.prepare) return;
  await entry.prepare((p, input) => callAs(app, placeOf(scope, w.a), p, input), w.a.ids);
  await refresh(w.a);
}

/** The valid call of the registry as A's owner: its status is valid and it holds nothing of B. */
async function validCall(path: string, scope: Scope): Promise<void> {
  const entry = entryOf(path);
  if (!entry) throw new Error(`no isolation input for ${path}`);
  const place = placeOf(scope, w.a);
  await refresh(w.a);
  await prepareA(entry, scope);
  const answer = await callAs(app, place, path, entry.input(w.a.ids));
  expect(entry.valid ?? [200], JSON.stringify(answer.data)).toContain(answer.status);
  expect(leaksOf(answer.data, w.b)).toEqual([]);
  await expectBUnchanged();
}

/** The cases of the procedures of part `part`. */
export function describeProcedures(part: number): void {
  describe('the tenant API', () => {
    for (const { path, meta } of proceduresOfPart(part)) {
      const entry = entryOf(path);
      if (!entry) {
        it(`tenant procedure ${path}: has an entry in packages/server/test/isolation-inputs`, () => {
          expect.fail(`no isolation input for ${path}: add it to the file of its group`);
        });
        continue;
      }
      const swaps = Object.entries(entry.swap) as [string, string][];
      if (swaps.length === 0) {
        const valid = entry.valid ?? [200];
        it(`tenant procedure ${path}: A's member, with no id to swap, makes the valid call (${valid.join(' or ')}) and gets nothing of B`, async () => {
          await validCall(path, meta.scope);
        });
      }
      for (const [from, to] of swaps) {
        it(`tenant procedure ${path}: A's member with B's ${to} in place of A's ${from}`, async () => {
          await refresh(w.a);
          if (entry.prepareSwapped) await prepareA(entry, meta.scope);
          const ids = { ...w.a.ids, [from]: w.b.ids[to as keyof typeof w.b.ids] };
          const input = entry.input(ids);
          expect(JSON.stringify(input), 'the input carries the swapped id').toContain(
            String(w.b.ids[to as keyof typeof w.b.ids]),
          );
          const answer = await callAs(app, placeOf(meta.scope, w.a), path, input);
          expectNothingOfB(answer, input);
          const refusal = entry.swapRefusal?.[from as keyof typeof w.a.ids];
          if (refusal !== undefined) {
            expect(answer.status, JSON.stringify(answer.data)).toBe(refusal);
          }
          await expectBUnchanged();
        });
      }
      it(`tenant procedure ${path}: A's session on B's host, with B's ids`, async () => {
        // Here, for this case runs for every entry: a status for an id that is not swapped asserts nothing.
        expect(Object.keys(entry.swap), 'the ids swapRefusal names are swapped').toEqual(
          expect.arrayContaining(Object.keys(entry.swapRefusal ?? {})),
        );
        const session = meta.scope === 'app' ? w.a.ownerApp : w.a.owner;
        const input = entry.input(w.b.ids);
        const answer = await callAs(
          app,
          { host: w.b.ids.host, cookie: session.cookie },
          path,
          input,
        );
        await expectRefusedOnB(meta.scope, answer, path, 401);
        await expectBUnchanged();
      });
      it(`tenant procedure ${path}: a user signed in on B's host who is no member of B`, async () => {
        const input = entry.input(w.b.ids);
        const answer = await callAs(
          app,
          { host: w.b.ids.host, cookie: w.outsider.cookie },
          path,
          input,
        );
        await expectRefusedOnB(meta.scope, answer, path, 403);
        await expectBUnchanged();
      });
    }
  });
}

/** The valid calls of the procedures with ids. */
export function describeValidCalls(): void {
  describe('the valid calls as A of the procedures with ids, in registry order', () => {
    const contractPaths = new Set(tenantProcedures.map((p) => p.path));
    for (const [path, entry] of procedureInputs) {
      if (Object.keys(entry.swap).length === 0 && contractPaths.has(path)) continue;
      const valid = entry.valid ?? [200];
      it(`tenant procedure ${path}: the valid call as A answers ${valid.join(' or ')}`, async () => {
        expect(contractPaths.has(path), `${path} is not a procedure of the tenant contract`).toBe(
          true,
        );
        await validCall(
          path,
          tenantProcedures.find((p) => p.path === path)?.meta.scope ?? 'tenant',
        );
      });
    }
  });
}
