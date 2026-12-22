// Track T15V wiring (autobuild/steps/T15VS08.md): the VIES and Peppol access-point adapters are
// reached by the package name, as tracks T15K and T15S will import them, and their egress entries
// and environment variables are declared. Only `@erp/server/adapters` is imported, never a file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as adapters from '@erp/server/adapters';
import {
  type EInvoiceAdapter,
  EInvoiceError,
  einvoiceAdapter,
  resetEInvoiceFixture,
  type ViesAdapter,
  viesAdapter,
} from '@erp/server/adapters';
import { afterEach, beforeEach, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..', '..', '..');
const AT = new Date('2026-12-20T09:30:00.000Z');

beforeEach(() => resetEInvoiceFixture());
afterEach(() => resetEInvoiceFixture());

it('wiring: with no source set, APP_ENV chooses the fixtures locally, VIES and no access point when hosted', () => {
  const viesTest = viesAdapter({ APP_ENV: 'test' });
  const einvoiceTest = einvoiceAdapter({ APP_ENV: 'test' });
  expect(viesTest?.source).toBe('fixture');
  expect(einvoiceTest?.provider).toBe('fixture');

  // Built, never called: no network in this test.
  const viesProduction = viesAdapter({ APP_ENV: 'production' });
  expect(viesProduction?.source).toBe('vies');
  expect(typeof viesProduction?.check).toBe('function');
  expect(einvoiceAdapter({ APP_ENV: 'production' })).toBeNull();

  expect(viesAdapter({ APP_ENV: 'test', VIES_SOURCE: 'off' })).toBeNull();
  expect(viesAdapter({ APP_ENV: 'production', VIES_SOURCE: 'off' })).toBeNull();
  expect(einvoiceAdapter({ APP_ENV: 'test', EINVOICE_SOURCE: 'off' })).toBeNull();
  expect(einvoiceAdapter({ APP_ENV: 'production', EINVOICE_SOURCE: 'off' })).toBeNull();
});

it('wiring: the VIES fixture answers valid, invalid and unavailable through the exported names', async () => {
  const vies = viesAdapter({ APP_ENV: 'test' }, { now: () => AT }) as ViesAdapter;
  // A German number: the fixture never says a Swedish number is valid.
  expect(await vies.check({ country: 'DE', number: '123456788' })).toEqual({
    status: 'valid',
    name: 'Fixture DE 123456788',
    requestIdentifier: 'FIX-123456788',
    checkedAt: AT.toISOString(),
  });
  expect(await vies.check({ country: 'DE', number: 'DE123456789' })).toEqual({
    status: 'invalid',
    requestIdentifier: 'FIX-123456789',
    checkedAt: AT.toISOString(),
  });
  expect(await vies.check({ country: 'DE', number: '000123456' })).toEqual({
    status: 'unavailable',
    checkedAt: AT.toISOString(),
    detail: 'fixture',
  });
});

it('wiring: the access-point fixture registers, looks up, sends and reports pending then delivered', async () => {
  const einvoice = einvoiceAdapter({ APP_ENV: 'test' }, { now: () => AT }) as EInvoiceAdapter;
  const { providerRef } = await einvoice.registerSender({
    tenantId: 'tenant-wiring',
    legalEntityId: 'le-wiring',
    name: 'Wiring AB',
    country: 'SE',
    vatNumber: 'SE556036079301',
    registrationNumber: '5560360793',
    peppolId: '0007:5560360793',
    address: { line1: 'Gatan 1', postalCode: '11122', city: 'Stockholm' },
  });
  expect(providerRef).toBe('FIXREF-le-wiring');

  expect(await einvoice.lookup('0007:5560360793')).toEqual({
    reachable: true,
    documentTypes: ['invoice', 'credit_note'],
  });

  const { providerId } = await einvoice.send({
    providerRef,
    receiverId: '0007:5560360793',
    documentType: 'invoice',
    ubl: new TextEncoder().encode('<Invoice/>'),
    idempotencyKey: 'wiring-1',
  });
  expect(providerId).toBe('FIXSEND-1');

  expect(await einvoice.status(providerId)).toEqual({ state: 'pending' });
  expect(await einvoice.status(providerId)).toEqual({
    state: 'delivered',
    at: AT.toISOString(),
  });
});

it('wiring: EInvoiceError is the exported class and vendor-http stays internal', async () => {
  const einvoice = einvoiceAdapter({ APP_ENV: 'test' }) as EInvoiceAdapter;
  const error = await einvoice.lookup('not-a-participant').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(EInvoiceError);
  expect(error).toMatchObject({ code: 'invalid_participant', transient: false });

  expect('vendorRequest' in adapters).toBe(false);
  expect('VendorHttpError' in adapters).toBe(false);
  expect(adapters.VIES_DEFAULT_URL).toBe(
    'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
  );
  expect(adapters.STORECOVE_DEFAULT_URL).toBe('https://api.storecove.com/api/v2');
});

it('wiring: the egress allow list holds both adapter files and .env.example declares the variables', () => {
  const allow = JSON.parse(
    readFileSync(join(root, 'tools', 'checks', 'egress-allow.json'), 'utf8'),
  ) as { file: string }[];
  const files = allow.map((entry) => entry.file);
  expect(files).toContain('packages/server/src/adapters/vies.ts');
  expect(files).toContain('packages/server/src/adapters/einvoice.ts');
  expect(files.filter((file) => file.includes('vendor-http'))).toEqual([]);

  const declared = readFileSync(join(root, '.env.example'), 'utf8')
    .split('\n')
    .map((line) => /^([A-Z0-9_]+)=/.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);
  for (const name of [
    'VIES_SOURCE',
    'VIES_URL',
    'EINVOICE_SOURCE',
    'STORECOVE_URL',
    'STORECOVE_API_KEY',
  ]) {
    expect(declared).toContain(name);
  }
});
