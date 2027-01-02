// The lists and setters of the websites (track TWS1, step S05): which version is picked until TWS6,
// a key given twice, the order the lists run in, and that one failing line fails the whole change.
// Each case has fresh modules, as a process that has just started.
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as shared from '../../src/sites/index.ts';
import { inChange, outcome, outcomeById } from './seams-support.ts';
import { makeSite } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Sites = typeof shared;
let sites: Sites;
let t: TestTenant;
/** A change in which nothing is found: an erasure asks for the visitors of the record first. */
const noTx = { tenantId: newId(), query: async () => [] } as unknown as TenantWriteTx;

beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});
beforeEach(async () => {
  vi.resetModules();
  sites = await import('../../src/sites/index.ts');
});

const site: shared.LiveSite = {
  tenantId: newId(),
  siteId: newId(),
  host: 'www.example.test',
  kind: 'subdomain',
  mainHost: 'www.example.test',
  mode: 'open',
  features: new Set(),
  status: 'live',
  versionId: newId(),
  approvalId: newId(),
  sha256: 'a'.repeat(64),
};

describe('pick', () => {
  it('is the live version, kept, until a picker is set', async () => {
    expect(await sites.pickVersion(site, 'home', null)).toEqual({
      versionId: site.versionId,
      keep: true,
    });
    const versionId = newId();
    const asked: unknown[] = [];
    sites.setVersionPicker(async (...given) => {
      asked.push(given);
      return { versionId, keep: false };
    });
    const visitor = { id: newId(), marketing: false, landingUrl: null };
    expect(await sites.pickVersion(site, 'home', visitor)).toEqual({ versionId, keep: false });
    expect(asked).toEqual([[site, 'home', visitor]]);
    expect(sites.siteSeamKeys()).toEqual(['picker']);
  });
});

describe('loaders', () => {
  it('are found by their key; an unknown one is null; a key given twice is a TypeError', async () => {
    const loader: shared.SiteLoader = {
      live: true,
      load: async (_site, section, language) => [section.part, language],
    };
    sites.registerSiteLoader('schedule.times', loader);
    expect(sites.siteLoader('schedule.times')).toBe(loader);
    for (const key of ['profile.current', '__proto__', 'constructor', '']) {
      expect(sites.siteLoader(key), key).toBeNull();
    }
    expect(() => sites.registerSiteLoader('schedule.times', { ...loader })).toThrow(TypeError);
    expect(() => sites.registerSiteLoader('', loader)).toThrow(TypeError);
    expect(sites.siteLoader('schedule.times')).toBe(loader);
    const section = { id: 's1', part: 'booking', variant: 'plain', content: {}, facts: [] };
    expect(await loader.load(site, section, 'sv')).toEqual(['booking', 'sv']);
  });
});

describe('the lists of a withdrawn consent and of an erased person', () => {
  it('run in the order of the keys, each line after the last one ended, with what was given', async () => {
    const ran: unknown[] = [];
    const line =
      (name: string) =>
      async (tx: unknown, ...rest: unknown[]) => {
        expect(tx).toBe(noTx);
        ran.push(`${name} begins`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        ran.push([name, ...rest]);
      };
    for (const key of ['orders', 'chats', 'entries']) {
      sites.onConsentBack(key, line(key));
      sites.onSitePersonErased(key, line(key));
    }
    const who = { siteId: newId(), visitorId: newId(), all: false };
    await sites.consentTakenBack(noTx, who);
    const inOrder = (...given: unknown[]) =>
      ['chats', 'entries', 'orders'].flatMap((key) => [`${key} begins`, [key, ...given]]);
    expect(ran).toEqual(inOrder(who));
    ran.length = 0;
    const [typeId, recordId] = [newId(), newId()];
    await sites.eraseSitePerson(noTx, typeId, recordId);
    expect(ran).toEqual(inOrder(typeId, recordId));
  });

  it('a second line under one key is a TypeError, also beside those of registerSites()', () => {
    sites.registerSites();
    const before = sites.siteSeamKeys();
    expect(before).toEqual(expect.arrayContaining(['consent:outcomes', 'erase:outcomes']));
    for (const add of [sites.onConsentBack, sites.onSitePersonErased]) {
      expect(() => add('outcomes', async () => {})).toThrow(TypeError);
      add('mine', async () => {});
      expect(() => add('mine', async () => {})).toThrow(TypeError);
    }
    // Called again it adds nothing and does not trip over its own lines.
    sites.registerSites();
    expect(sites.siteSeamKeys()).toEqual([...before, 'consent:mine', 'erase:mine'].sort());
  });

  it('one line of an erasure that fails leaves everything as it was', async () => {
    // The product's own modules here: one database client for the change and the seams.
    const made = await makeSite(t);
    const o = outcome(made);
    const { id } = await inChange(t, (tx) => shared.recordSiteOutcome(tx, o));
    const before = await outcomeById(t, id);
    shared.registerSites();
    let fails = true;
    let ranLast = false;
    shared.onSitePersonErased('test.1', async () => {
      if (fails) throw new Error('no answer');
    });
    shared.onSitePersonErased('test.2', async () => {
      ranLast = true;
    });
    const erase = () =>
      inChange(t, (tx) => shared.eraseSitePerson(tx, o.typeId as string, o.recordId));
    await expect(erase()).rejects.toThrow('no answer');
    expect(ranLast).toBe(false);
    expect(await outcomeById(t, id)).toEqual(before);
    fails = false;
    await erase();
    expect(ranLast).toBe(true);
    expect(await outcomeById(t, id)).toMatchObject({ record_id: null, lead_record_id: null });
  });
});
