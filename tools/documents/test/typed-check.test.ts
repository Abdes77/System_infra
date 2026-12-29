// The check of existing configuration (tools/documents/typed-check.mjs) on the test database, as a
// command and in this process. Every tenant is the test's own; other tests of the run have tenants
// there too, so the walk over the active tenants keeps to those of the case.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  publishVersion,
  purgeTenants,
  type Tenant,
  tenantWith,
} from '../../../packages/config/test/contract/helpers.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { inTenant } from '../../../packages/db/test/contract/support.ts';
import {
  type DocObject,
  fieldOf,
  invoiceDoc,
  invoiceSchema,
  typeByKey,
} from '../../../packages/records/test/documents/support.ts';

import { activeTenants, parseArgs, runCheck, UsageError } from '../typed-check.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
afterAll(purgeTenants);

interface Ran {
  code: number | null;
  lines: string[];
  errors: string;
}
/** Runs the command as a process, with the environment of the test run. */
function command(...args: string[]): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', 'tools/documents/typed-check.mjs', ...args],
      { cwd: root, env: process.env },
    );
    let out = '';
    let errors = '';
    child.stdout.on('data', (d) => {
      out += d;
    });
    child.stderr.on('data', (d) => {
      errors += d;
    });
    child.on('error', reject);
    child.on('close', (code) =>
      resolve({ code, lines: out.split('\n').filter((l) => l !== ''), errors }),
    );
  });
}
/** The same in this process; with `mine` the walk over the active tenants reads only those. */
async function run(args: string[], mine: Tenant[] = []): Promise<Omit<Ran, 'errors'>> {
  const lines: string[] = [];
  const ids = mine.map((t) => t.tenantId);
  const code = await runCheck(parseArgs(args), {
    log: (line: string) => lines.push(line),
    async *tenants(api: Parameters<typeof activeTenants>[0]) {
      for await (const id of activeTenants(api)) if (ids.includes(id)) yield id;
    },
  });
  return { code, lines };
}

const EMPTY = { schemaVersion: 2 as const, objects: [] };
const invoice = typeByKey(invoiceSchema(), 'invoice');
const status = fieldOf(invoice, 'status');
/** A tenant pinned to a template of its own that brings the invoice types. */
async function onTemplate(storage: 1 | 2 = 2): Promise<{ tenant: Tenant; templateId: string }> {
  const templateId = newId();
  await publishVersion(templateId, 1, { schemaVersion: 2, objects: invoiceDoc() });
  return { tenant: await tenantWith(EMPTY, [{ templateId, version: 1 }], storage), templateId };
}
/** Puts a document into the published version, as one stored before the rule was. */
async function store(tenant: Tenant, change: { objects?: unknown[]; pins?: unknown[] }) {
  await inTenant(
    'migrator',
    tenant.target,
    tenant.tenantId,
    async (c) => {
      const doc = change.objects ? { schemaVersion: 2, objects: change.objects } : null;
      const rows = await c.query(
        `update tenant.config_versions
            set doc = coalesce($2::jsonb, doc), pins = coalesce($3::jsonb, pins)
          where tenant_id = $1::uuid returning version`,
        [
          tenant.tenantId,
          doc && JSON.stringify(doc),
          change.pins ? JSON.stringify(change.pins) : null,
        ],
      );
      expect(rows).toHaveLength(1);
    },
    true,
  );
}
/** The removal of the template's field `status`, as a tenant's document holds it. */
const withoutStatus = (templateId: string) => ({
  id: status.id,
  kind: 'field',
  key: status.key,
  rev: 2,
  base: { layer: templateId, rev: 1 },
  removed: true,
});
const ownTypes = () => {
  const ids = { company: newId(), invoice: newId(), line: newId(), tax: newId() };
  const objects = invoiceDoc(ids).map((o): DocObject => ({ ...o, key: `x_${o.key}` }));
  return { ids, objects };
};

describe('tsx tools/documents/typed-check.mjs', () => {
  it('typed check: the command exits 0 for a sound tenant', async () => {
    const { tenant } = await onTemplate();
    expect(await command('--tenant', tenant.tenantId, '--least', '1')).toEqual({
      code: 0,
      lines: ['1 tenant(s) read, 0 refused'],
      errors: '',
    });
  });

  it('typed check: the command exits 1 for a refused tenant and names the object', async () => {
    const { tenant, templateId } = await onTemplate(1);
    await store(tenant, { objects: [withoutStatus(templateId)] });
    expect(await command('--tenant', tenant.tenantId)).toEqual({
      code: 1,
      lines: [
        `${tenant.tenantId} objects.${invoice.id} invalid_column`,
        '1 tenant(s) read, 1 refused',
      ],
      errors: '',
    });
  });

  it('typed check: the command exits 2 on a wrong argument, with the usage', async () => {
    const ran = await command('--nothing');
    expect(ran).toMatchObject({ code: 2, lines: [] });
    expect(ran.errors).toContain('usage:');
  });

  it('typed check: the walk reads the active tenants and names each broken rule', async () => {
    const sound = [(await onTemplate(1)).tenant, (await onTemplate(2)).tenant];
    // A field of the template removed: found only with the template layer.
    const { tenant: dropped, templateId } = await onTemplate(1);
    await store(dropped, { objects: [withoutStatus(templateId)] });
    // The types in the tenant's own document: found only by the rule on layers.
    const bringer = await tenantWith(EMPTY, [], 1);
    const { ids, objects } = ownTypes();
    await store(bringer, { objects });

    const { code, lines } = await run([], [...sound, dropped, bringer]);
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe('4 tenant(s) read, 2 refused');
    expect(lines.slice(0, -1).sort()).toEqual(
      [
        `${dropped.tenantId} objects.${invoice.id} invalid_column`,
        ...[ids.invoice, ids.line, ids.tax].map(
          (id) => `${bringer.tenantId} objects.${id} invalid_storage`,
        ),
      ].sort(),
    );
  });

  it('typed check: --least asks for tenants with a configuration', async () => {
    const { tenant } = await onTemplate();
    const bare = await tenantWith(null);
    const both = [tenant, bare];
    expect(await run(['--least', '1'], both)).toEqual({
      code: 0,
      lines: ['1 tenant(s) read, 0 refused'],
    });
    expect(await run(['--least=2'], both)).toMatchObject({ code: 1 });
    expect(await run(['--least', '1'], [])).toMatchObject({ code: 1 });
    expect(await run([], [bare])).toEqual({ code: 0, lines: ['0 tenant(s) read, 0 refused'] });
  });

  it('typed check: a tenant that cannot be read is named, without what it holds', async () => {
    const { tenant: lost } = await onTemplate(1);
    await store(lost, { pins: [{ templateId: newId(), version: 7 }] });
    const { tenant: broken } = await onTemplate(1);
    await store(broken, { objects: [{ id: newId(), secret: 'a private value' }] });
    const { tenant: sound } = await onTemplate();
    const { code, lines } = await run([], [lost, broken, sound]);
    expect(code).toBe(1);
    expect(lines).toHaveLength(3);
    expect(lines).toContain(`${lost.tenantId} cannot be read: MissingTemplate`);
    expect(lines.join()).toContain(`${broken.tenantId} cannot be read: `);
    expect(lines.join()).not.toContain('private');
    expect(lines.at(-1)).toBe('1 tenant(s) read, 0 refused');
  });

  it('typed check: the arguments', () => {
    const tenant = newId();
    expect(parseArgs([])).toEqual({ target: undefined, least: 0, tenant: undefined });
    expect(parseArgs(['--target', 'dev', '--least=3', '--tenant', tenant])).toEqual({
      target: 'dev',
      least: 3,
      tenant,
    });
    for (const wrong of [
      ['--nothing'],
      ['dev'],
      ['--least'],
      ['--least', 'all'],
      ['--least', '-1'],
      ['--least='],
      ['--target'],
      ['--target', 'elsewhere'],
      ['--target', '--least'],
      ['--tenant', 'acme'],
      ['--least', '1', '--least', '0'],
    ]) {
      expect(() => parseArgs(wrong), wrong.join(' ')).toThrow(UsageError);
    }
  });
});
