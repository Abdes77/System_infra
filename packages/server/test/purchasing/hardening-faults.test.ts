// What fails in the middle of a purchasing command, and where the texts of people go (step T17OS17;
// docs/THREAT_MODEL.md, "Purchase orders and goods receipts (track T17O)"). Every command that
// writes is broken off at its last step, after its rows, its number and its counters were written: by an
// error, and by a connection that is gone. Nothing of it may be left, and the same command sent again
// is carried out, with the number the first one would have had.
import type { completeCommand } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cancelOrder,
  closeOrder,
  placeOrder,
  usePlacingFaultForTests,
} from '../../src/purchasing/orders.ts';
import { postReceipt, receiptFromOrder, reverseReceipt } from '../../src/purchasing/receipts.ts';
import * as hooks from '../../src/purchasing/stock-hooks.ts';
import { testApp } from '../../src/testing.ts';
import { errorOf } from '../invoicing/support.ts';
import {
  asOwner,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  expectEventPerVersion,
  type PurchasingWorkspace,
  place,
  postDraft,
  purchasingWorkspace,
  recalcAsJob,
  storedOrder,
  storedReceipt,
  storedReceipts,
  traces,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

/** What happens in place of the last step of a command, in its transaction; null: the step itself. */
const last = vi.hoisted(() => ({
  fault: null as ((tx: Parameters<typeof completeCommand>[0]) => Promise<void>) | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    completeCommand: async (...args: Parameters<typeof real.completeCommand>) => {
      await last.fault?.(args[0]);
      return real.completeCommand(...args);
    },
  };
});

let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace();
  to = documentMaker(w);
  tenantId = w.ws.tenantId;
}, 120_000);
afterEach(async () => {
  last.fault = null;
  usePlacingFaultForTests(null);
  vi.restoreAllMocks();
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  await purgeTenant(tenantId);
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
}, 60_000);

const only = <T>(found: readonly T[]): T => {
  const [one, ...more] = found;
  if (one === undefined || more.length > 0) throw new Error(`${found.length} found, not one`);
  return one;
};
/** Ends the connection the change runs on, as a restart of the database does. */
const lose = async (tx: Parameters<typeof completeCommand>[0]): Promise<void> => {
  await tx.query('select pg_terminate_backend(pg_backend_pid())');
};

// ---------- each command, ready to run ----------

interface Ready {
  order: string;
  run: (commandId: string) => Promise<unknown>;
  /** What stands there once it was carried out. */
  done: () => Promise<unknown>;
  expected: unknown;
}
/** An order of ten in a company of its own, so that its first numbers are the first of a series. */
async function drafted() {
  const own = await w.addEntity();
  const order = await to.order({ legal_entity: own.id });
  return { id: order.id, line: only(order.lines) };
}
async function placed() {
  const order = await drafted();
  await place(w.admin, order.id);
  return order;
}
const stateOf = async (id: string) => {
  const { status, number, receipt_state } = await storedOrder(tenantId, id);
  return [status, number, receipt_state];
};
const receiptStateOf = async (id: string) => {
  const { status, number } = (await storedReceipt(tenantId, id)).header;
  return [status, number];
};

const READY: Record<string, () => Promise<Ready>> = {
  'a placing': async () => {
    const { id } = await drafted();
    return {
      order: id,
      run: (commandId) => placeOrder(w.admin, { id, expectedVersion: 1, commandId }),
      done: () => stateOf(id),
      expected: ['posted', 'PO-2026-000001', 'none'],
    };
  },
  'a closing': async () => {
    const { id } = await placed();
    return {
      order: id,
      run: (commandId) => closeOrder(w.admin, { id, commandId }),
      done: async () => (await storedOrder(tenantId, id)).closed_at !== null,
      expected: true,
    };
  },
  'a cancelling': async () => {
    const { id } = await placed();
    return {
      order: id,
      run: (commandId) => cancelOrder(w.admin, { id, commandId }),
      done: () => stateOf(id),
      expected: ['reversed', 'PO-2026-000001', 'none'],
    };
  },
  'a receipt made of an order': async () => {
    const { id } = await placed();
    return {
      order: id,
      run: (commandId) => receiptFromOrder(w.admin, { orderId: id, commandId }),
      done: async () =>
        (await storedReceipts(tenantId, id)).map(({ header, lines }) => [
          header.status,
          lines.length,
        ]),
      expected: [['draft', 1]],
    };
  },
  'a posting': async () => {
    const { id, line } = await placed();
    const receipt = await to.receipt(id, [[line, 4]]);
    return {
      order: id,
      run: (commandId) => postReceipt(w.admin, { id: receipt.id, expectedVersion: 1, commandId }),
      done: () => receiptStateOf(receipt.id),
      expected: ['posted', 'GR-2026-000001'],
    };
  },
  'a reversal': async () => {
    const { id, line } = await placed();
    const receipt = await to.receipt(id, [[line, 4]]);
    await postDraft(w.admin, receipt.id);
    return {
      order: id,
      run: (commandId) => reverseReceipt(w.admin, { id: receipt.id, commandId }),
      done: () => receiptStateOf(receipt.id),
      expected: ['reversed', 'GR-2026-000001'],
    };
  },
};
const COMMANDS = Object.keys(READY);

/** Runs the command while it cannot end: it fails, nothing is left, and sent again it is carried out. */
async function expectWholeOrNothing(ready: Ready, broken: () => void, mended: () => void) {
  const before = await traces(tenantId, ready.order);
  const commandId = newId();
  broken();
  let error: unknown;
  try {
    error = await errorOf(() => ready.run(commandId));
  } finally {
    mended();
  }
  expect(error).toBeInstanceOf(Error);
  // No row, no version, no event, no audit row, no command, and no number of any series.
  expect(await traces(tenantId, ready.order)).toEqual(before);
  await ready.run(commandId);
  expect(await ready.done()).toEqual(ready.expected);
  await expectEventPerVersion(tenantId, ready.order);
  return error;
}

describe('a command that does not end leaves nothing, and is carried out when sent again', () => {
  it.each(COMMANDS)('%s whose last step fails', async (name) => {
    const ready = await (READY[name] as () => Promise<Ready>)();
    const error = await expectWholeOrNothing(
      ready,
      () => {
        last.fault = async () => {
          throw new Error('stopped');
        };
      },
      () => {
        last.fault = null;
      },
    );
    expect(error).toEqual(new Error('stopped'));
  });

  it.each(COMMANDS)('%s whose connection is lost at its last step', async (name) => {
    const ready = await (READY[name] as () => Promise<Ready>)();
    let lost = 0;
    await expectWholeOrNothing(
      ready,
      () => {
        last.fault = async (tx) => {
          lost += 1;
          await lose(tx);
        };
      },
      () => {
        last.fault = null;
      },
    );
    // Once: a change that may have been written is never tried again behind the caller's back.
    expect(lost).toBe(1);
  });

  it('a placing whose connection is lost right after its number was taken', async () => {
    await expectWholeOrNothing(
      await (READY['a placing'] as () => Promise<Ready>)(),
      () => usePlacingFaultForTests(lose),
      () => usePlacingFaultForTests(null),
    );
  });

  it('a placing whose stock check fails', async () => {
    await expectWholeOrNothing(
      await (READY['a placing'] as () => Promise<Ready>)(),
      () => vi.spyOn(hooks, 'checkOrderStock').mockRejectedValue(new Error('stopped')),
      () => vi.restoreAllMocks(),
    );
  });

  it.each(['a posting', 'a reversal'])('%s whose stock hook loses the connection', async (name) => {
    await expectWholeOrNothing(
      await (READY[name] as () => Promise<Ready>)(),
      () => {
        const gone = async (c: hooks.PurchasingChangeCtx): Promise<never> => {
          await lose(c.tx);
          throw new Error('the connection answered');
        };
        vi.spyOn(hooks, 'receiptStock').mockImplementation(gone);
        vi.spyOn(hooks, 'reverseReceiptStock').mockImplementation(gone);
      },
      () => vi.restoreAllMocks(),
    );
  });

  it.each(['a posting', 'a reversal'])(
    '%s whose stock hook gives an event that cannot be sent',
    async (name) => {
      await expectWholeOrNothing(
        await (READY[name] as () => Promise<Ready>)(),
        () => {
          const answer = { moveId: null, values: new Map<string, number>() };
          const events = [{ topic: '', payload: {} }];
          vi.spyOn(hooks, 'receiptStock').mockResolvedValue({ ...answer, events });
          vi.spyOn(hooks, 'reverseReceiptStock').mockResolvedValue({ ...answer, events });
        },
        () => vi.restoreAllMocks(),
      );
    },
  );
});

// ---------- the texts of people ----------

describe('what people write on orders and receipts', () => {
  it('is in no log line, no event, no kept command and no audit row of a command', async () => {
    const MARK = `people-${newId()}`;
    const said: string[] = [];
    const heard = (...parts: unknown[]) => {
      said.push(parts.map((part) => (part instanceof Error ? part.stack : String(part))).join(' '));
    };
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
      vi.spyOn(stream, 'write').mockImplementation(((...args: unknown[]) => {
        heard(args[0]);
        return write(...args);
      }) as typeof stream.write);
    }
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation(heard);
    }
    const { session } = w.ws.members.admin;
    // What a server sends to the error tracker is heard too.
    const reportError = (error: unknown, info: { requestId: string }) => {
      heard(error, info.requestId);
    };
    const call = async (path: string, input: Record<string, unknown>) => {
      const answer = (await testApp({ reportError })
        .as(session, w.ws.host)
        .call(path, { commandId: newId(), ...input })) as { status: number; data: unknown };
      return answer;
    };

    const { id, lines } = await to.order(
      { note: `${MARK} order`, supplier_reference: `${MARK} reference` },
      [{ description: `${MARK} description` }],
    );
    await recalcAsJob(w, id);
    const at = async (order: string) => (await storedOrder(tenantId, order)).version;
    const statuses: number[] = [];
    const keep = async (answered: Promise<{ status: number }>) => {
      statuses.push((await answered).status);
    };
    // A refusal says where and why, never what stands there.
    const refusal = await call('purchasing.orders.place', { id, expectedVersion: 99 });
    expect(refusal.status).toBe(409);
    await keep(call('purchasing.orders.place', { id, expectedVersion: await at(id) }));
    const receipt = await to.receipt(id, [[only(lines), 11]]);
    await to.change('receipt', receipt.id, { note: `${MARK} note`, delivery_note: `${MARK} slip` });
    const line = only(receipt.lines);
    await to.change('receiptLine', line, { note: `${MARK} line` });
    const version = async () => (await storedReceipt(tenantId, receipt.id)).header.version;
    const post = async () =>
      call('purchasing.receipts.post', { id: receipt.id, expectedVersion: await version() });
    const tooMuch = await post();
    expect(tooMuch.status).toBe(422);
    await to.change('receiptLine', line, { quantity: 4 });
    // A fault nobody foresaw is logged, and says nothing of the receipt either.
    const before = said.length;
    vi.spyOn(hooks, 'receiptStock').mockRejectedValueOnce(new Error('stopped'));
    const broken = await post();
    expect(broken.status).toBe(500);
    expect(said.slice(before).join('\n')).toContain('stopped');
    await keep(post());
    await keep(call('purchasing.receipts.reverse', { id: receipt.id }));
    await keep(call('purchasing.receipts.fromOrder', { orderId: id }));
    await keep(call('purchasing.orders.close', { id }));
    const other = await to.order({ note: `${MARK} other` });
    await place(w.admin, other.id);
    await keep(call('purchasing.orders.cancel', { id: other.id }));
    expect(statuses).toEqual(statuses.map(() => 200));

    for (const { data } of [refusal, tooMuch, broken]) {
      expect(JSON.stringify(data)).not.toContain(MARK);
    }
    expect(said.filter((line) => line.includes(MARK))).toEqual([]);
    const found = await asOwner(tenantId, (c) =>
      c.query<{ place: string; n: number }>(
        `select place, count(*)::int as n from (
           select 'event ' || topic as place, payload::text as body
             from tenant.outbox where tenant_id = $1::uuid
           union all
           select 'event ' || topic, payload::text
             from tenant.outbox_v2 where tenant_id = $1::uuid
           union all
           select 'command ' || c.action, to_jsonb(c)::text
             from tenant.command_log c where c.tenant_id = $1::uuid
           union all
           select 'audit ' || a.action, to_jsonb(a)::text
             from tenant.audit_log a where a.tenant_id = $1::uuid
           union all
           select 'audit ' || a.action, to_jsonb(a)::text
             from tenant.audit_log_v2 a where a.tenant_id = $1::uuid
         ) kept
         where position($2 in body) > 0 group by place order by place`,
        [tenantId, MARK],
      ),
    );
    // Only where the record store keeps what a person saved: the audit rows of those saves.
    expect(found.map((row) => row.place)).toEqual(['audit record.create', 'audit record.update']);
  });
});
