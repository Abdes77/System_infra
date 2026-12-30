// K2, part 17, case 1 (docs/design/part-17.md section 5; step T17OS14): the seven procedures by every
// caller of `CALLERS`, one case each. What is expected comes from part-17-oracle.ts, written from
// docs/contracts/permissions.md. A caller who names a total or lines says so wrong first and then
// right: who may not see them gets one answer. Cases 2 to 4 are in part-17.test.ts.
//
// One workspace with every role published; one member takes the roles in turn. The documents the
// calls use up are made before the first case, counted with the oracle; a document is put back when
// the call left it as it was. A case that finds none makes its own, so the cases pass in any order.
// Proven elsewhere and not repeated here: every refusal by the state of a document or by a closed
// period, and each column a refusal may rest on, one at a time (packages/server/test/purchasing/{calculate,place,close,receipts,
// receipt-refusals}.test.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overrideFeatures } from '../../../server/test/permissions/support.ts';
import {
  CALLS,
  type Call,
  type Expected,
  expectedOf,
  type Facts,
  hiddenOf,
  type Shown,
  showsOrderLine,
} from './part-17-oracle.ts';
import {
  CALLERS,
  type Caller,
  callers,
  type Doc,
  inputOf,
  matrixWorkspace,
  nothing,
  type Res,
  refusal,
  rolesOf,
  SEK,
  type Slot,
  STATES,
  type State,
  type Which,
} from './part-17-support.ts';

const m = matrixWorkspace(callers);
const NOT_FOUND: Expected = { ok: false, status: 404, code: 'NOT_FOUND' };

/** What the caller says of what they were shown, or of the lines to close, in the order it is sent. */
const NAMED: Partial<Record<Call, readonly Shown[]>> = {
  'orders.place': ['wrong', 'right', 'none'],
  'orders.close': ['wrong', 'right', 'none'],
  'receipts.post': ['wrong', 'right', 'none'],
};
const formsOf = (call: Call): readonly Shown[] => NAMED[call] ?? ['none'];
const rowsOf = (caller: Caller): readonly Which[] => {
  const one = CALLERS[caller];
  return 'rows' in one ? one.rows : ['ok'];
};
/** What stands on the documents of the support file, and on the receipt `fromOrder` makes of one. */
const factsOf = (which: Which): Facts => ({
  mine: which === 'mine',
  order: { supplier_reference: which },
  orderLine: { position: 1 },
  receipt: { delivery_note: which },
  receiptLine: { position: 2 },
  made: { receipt: {}, receiptLine: { position: 1 } },
});
const wants = (caller: Caller, call: Call, which: Which, shown: Shown = 'none', line = '') =>
  expectedOf(call, rolesOf(caller), m.w.types, factsOf(which), shown, line);

const cells = callers.flatMap((caller) => CALLS.map((call): [Call, Caller] => [call, caller]));
/** How many documents the cells find missing when they run in their order: what is made ahead. */
function needsOf(): Map<Slot, number> {
  const there = new Map<Slot, number>();
  const needs = new Map<Slot, number>();
  const add = (to: Map<Slot, number>, state: State, which: Which, n: number) =>
    to.set(`${state} ${which}`, (to.get(`${state} ${which}`) ?? 0) + n);
  for (const [call, caller] of cells) {
    const [state, leaves] = STATES[call];
    for (const which of rowsOf(caller)) {
      if ((there.get(`${state} ${which}`) ?? 0) > 0) add(there, state, which, -1);
      else add(needs, state, which, 1);
      const carried = formsOf(call).some((shown) => wants(caller, call, which, shown).ok);
      const after = carried ? leaves : state;
      if (after !== null) add(there, after, which, 1);
    }
  }
  return needs;
}

beforeAll(async () => {
  await m.open();
  await m.stockUp(needsOf());
}, 180_000);
afterAll(() => m.close(), 60_000);

describe('part 17 K2: the seven procedures', () => {
  // The model itself, against the words of design 4.6 and of the brief: a slip in it that agreed
  // with a slip of the code would show here.
  it('part 17 K2 case 1: the model says of the roles of the template what the design says, and every call has each answer in the table', () => {
    const code = (caller: Caller, call: Call, which: Which = 'ok', shown?: Shown) => {
      const want = wants(caller, call, which, shown);
      return want.ok ? 'ok' : want.code;
    };
    const all = (answer: string) => CALLS.map(() => answer);
    const said = (caller: Caller) => CALLS.map((call) => code(caller, call));
    expect(said('admin')).toEqual(all('ok'));
    expect(said('purchasing')).toEqual(all('ok'));
    // Reads all of it, money too, and does nothing.
    expect(said('finance')).toEqual(['ok', ...all('FORBIDDEN').slice(1)]);
    // Reads all of it but the money.
    expect(said('viewer')).toEqual(all('FORBIDDEN'));
    expect(said('sales')).toEqual(all('NOT_FOUND'));
    // Whose record it is decides, and what stands on it.
    for (const call of CALLS) {
      expect(code('their own orders and receipts', call), call).toBe('NOT_FOUND');
      expect(code('their own orders and receipts', call, 'mine'), call).toBe('ok');
    }
    for (const call of CALLS) {
      const answers = new Set(
        callers.flatMap((caller) => [code(caller, call), code(caller, call, 'other')]),
      );
      expect([...answers], call).toEqual(expect.arrayContaining(['ok', 'FORBIDDEN', 'NOT_FOUND']));
    }
  });

  it.each(cells)('part 17 K2 case 1: %s by %s', async (call, caller) => {
    await m.hold(caller);
    const [needs, leaves] = STATES[call];
    for (const which of rowsOf(caller)) {
      const doc: Doc = await m.take(needs, which);
      const want = (shown: Shown) => wants(caller, call, which, shown, doc.line);
      const forms = formsOf(call);
      const first = forms.findIndex((shown) => want(shown).ok);
      const refused = first < 0 ? forms : forms.slice(0, first);
      if (refused.length > 0) {
        const before = await m.left();
        const told = new Map<Shown, Res>();
        for (const shown of refused) {
          const got = await m.send(call, doc, shown);
          told.set(shown, got);
          expect(refusal(got), `${which} ${shown}`).toEqual(want(shown));
          if (got.status !== 404) continue;
          // What is not there for them is told as what is nowhere, word for word.
          expect(got, `${which} ${shown}`).toEqual(await m.send(call, nothing(), shown));
        }
        // Who is refused both ways gets one answer, whatever they say they were shown.
        const [wrong, right] = [told.get('wrong'), told.get('right')];
        if (wrong !== undefined && right !== undefined) expect(right).toEqual(wrong);
        // None of the refusals left anything.
        expect(await m.left(), which).toEqual(before);
      }
      if (first < 0) {
        m.put(needs, which, doc);
        continue;
      }

      const answer = await m.send(call, doc, forms[first]);
      expect(answer.status, `${which} ${JSON.stringify(answer.data)}`).toBe(200);
      if (leaves !== null) m.put(leaves, which, doc);
      if (call === 'orders.calculate') {
        // A line a rule hides is not in the answer, nor is it told that there is one.
        const net = showsOrderLine(rolesOf(caller), m.w.types, factsOf(which)) ? 60_000 : 0;
        expect(answer.data).toEqual({
          lines: net === 0 ? [] : [{ id: doc.line, net: SEK(net), issue: null }],
          netTotal: SEK(net),
          issues: [],
        });
      } else if (call === 'receipts.fromOrder') {
        expect(answer.data).toEqual({ id: expect.any(String) });
      } else {
        // §3.4: the record as they may see it.
        const row = answer.data as { id: string; values: Record<string, unknown> };
        expect(row.id).toBe(doc.id);
        const type = m.w.types[call.startsWith('orders.') ? 'order' : 'receipt'];
        const hidden = hiddenOf(rolesOf(caller), type);
        expect(Object.keys(row.values).filter((id) => hidden.has(id))).toEqual([]);
      }
    }
  });

  describe('with the feature off', () => {
    let off: ReturnType<typeof m.newApp>;
    beforeAll(async () => {
      await overrideFeatures(m.tenantId, { 'purchasing.orders': false });
      off = m.newApp();
    });
    afterAll(() => overrideFeatures(m.tenantId, { 'purchasing.orders': true }));

    it.each(CALLS.map((call) => [call]))(
      'part 17 K2 case 1: %s with the feature off is NOT_FOUND for everyone, before any other answer',
      async (call) => {
        const doc = await m.take(STATES[call][0], 'ok');
        const answers: Res[] = [];
        const ask = async (one: Doc) =>
          answers.push(await m.byMember(`purchasing.${call}`, inputOf(call, one, 'wrong'), off));
        for (const holder of ['nobody', 'a writer without post', 'viewer', 'admin'] as const) {
          await m.hold(holder);
          const before = await m.left();
          await ask(doc);
          await ask(nothing());
          expect(await m.left(), holder).toEqual(before);
        }
        expect(refusal(answers[0] as Res)).toEqual(NOT_FOUND);
        for (const one of answers) expect(one).toEqual(answers[0]);
        m.put(STATES[call][0], 'ok', doc);
      },
    );
  });
});
