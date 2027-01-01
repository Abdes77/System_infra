// Nobody who sends something to a website is written to (track TWS8, step S03; autobuild/SPEC.md
// Q45.807): over every path an entry can take, `sendEmail` is never called with the sender's
// address, and the workspace's mail log stays empty. Tenants of this file only.
import { getTenantDb } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as email from '../../../src/adapters/email.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { endWithoutLead } from '../../../src/sites/entries/store.ts';
import { closeEntry, recordSiteOutcome, releaseEntry } from '../../../src/sites/index.ts';
import { inChange, outcome } from '../seams-support.ts';
import { platformSql } from '../support.ts';
import {
  bind,
  changed,
  entryOf,
  type LeadSide,
  leadSide,
  republish,
  send,
  someone,
  work,
} from './lead-support.ts';

vi.mock('../../../src/adapters/email.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/adapters/email.ts')>();
  return { ...real, sendEmail: vi.fn(real.sendEmail) };
});

let side: LeadSide;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  side = await leadSide();
}, 60_000);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
  await closeConnections();
});

it('stored, suspect, done, refused, released, closed, erased, without a binding: no mail', async () => {
  const sent = vi.mocked(email.sendEmail);
  expect(vi.isMockFunction(sent)).toBe(true);
  const since = Date.now();
  const people: { email: string }[] = [];
  const from = async (over: Parameters<typeof send>[1] = {}): Promise<string> => {
    const who = someone();
    people.push(who);
    return send(side, { person: who, ...over });
  };
  const states: [string, string][] = [];
  const is = (id: string, state: string): void => void states.push([id, state]);

  is(await from(), 'done');
  is(await from({ suspect: true }), 'received');
  const booked = await from({ kind: 'booking', hold: true });
  is(booked, 'done');
  const cancelled = await from({ kind: 'order', hold: true });
  is(cancelled, 'failed');
  await inChange(side.t, async (tx) => {
    const { id } = await recordSiteOutcome(
      tx,
      outcome(side.site, { via: 'booking', kind: 'booking' }),
    );
    await releaseEntry(tx, booked, id);
    await closeEntry(tx, cancelled, 'cancelled');
  });
  const erased = await from();
  is(erased, 'failed');
  await inChange(side.t, (tx) =>
    endWithoutLead(tx, { id: erased }, 'person_erased', { all: true }),
  );
  await work(side);

  await republish(side, (objects) => changed(objects, side.ids.note, { body: { required: true } }));
  const refused = await from();
  is(refused, 'received');
  await work(side);
  expect((await entryOf(side, refused)).error_code).toBe('lead_refused');
  await bind(side, { ...side.ids, email: side.ids.note });
  const unbound = await from();
  is(unbound, 'received');
  await work(side);
  expect((await entryOf(side, unbound)).error_code).toBe('no_binding');

  for (const [id, state] of states) expect((await entryOf(side, id)).state, id).toBe(state);
  const addresses = new Set(people.map((who) => who.email));
  expect(addresses.size).toBe(states.length);
  expect(sent.mock.calls.filter(([message]) => addresses.has(String(message.to)))).toEqual([]);
  for (const to of addresses) expect(await email.readFakeInboxSince(to, since)).toEqual([]);
  const log = await getTenantDb(side.t.tenantId).read((tx) =>
    tx.query('select 1 from tenant.email_messages where tenant_id = $1::uuid', [tx.tenantId]),
  );
  expect(log).toEqual([]);
  expect(
    await platformSql('select 1 from platform.email_sends where tenant_id = $1::uuid', [
      side.t.tenantId,
    ]),
  ).toEqual([]);
}, 60_000);
