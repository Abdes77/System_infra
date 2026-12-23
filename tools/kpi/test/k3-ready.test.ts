// tools/kpi/k3-ready.mjs against a scratch database holding only the two tables it reads.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import { INDEXED_KEYS as MODEL_KEYS, MARKER_ID as MODEL_MARKER } from '../../perf/model.ts';
import { INDEXED_KEYS, MARKER_ID, verdict } from '../k3-ready.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const db = `erp_k3ready_${randomBytes(4).toString('hex')}`;
const tenant = randomUUID();
const type = randomUUID();
const ids = { status: randomUUID(), amount: randomUUID(), day: randomUUID() };

beforeAll(() => {
  const old = psql(`select datname from pg_database where datname like 'erp\\_k3ready\\_%'`);
  for (const name of old.split('\n').filter(Boolean)) {
    psql(`drop database if exists "${name}" with (force)`);
  }
  psql(`create database "${db}"`);
  psql(
    `create schema tenant; create schema perf_seed;
     create table tenant.record_index_fields (tenant_id uuid, type_id uuid, field_id uuid,
       ready boolean not null, primary key (tenant_id, type_id, field_id));
     create table perf_seed.marker (id text primary key, state jsonb not null)`,
    { db },
  );
});
afterAll(() => {
  psql(`drop database if exists "${db}" with (force)`);
});

const marker = (fields: Record<string, string>) =>
  JSON.stringify({ bigTenantId: tenant, typeId: type, fields });

function stage(opts: { ready?: boolean[]; marker?: boolean; omit?: string } = {}) {
  psql(`delete from tenant.record_index_fields; delete from perf_seed.marker`, { db });
  const keys = Object.keys(ids) as (keyof typeof ids)[];
  keys.forEach((k, n) => {
    if (k === opts.omit) return;
    const ready = opts.ready?.[n] ?? true;
    psql(
      `insert into tenant.record_index_fields values ('${tenant}', '${type}', '${ids[k]}', ${ready})`,
      { db },
    );
  });
  if (opts.marker !== false) {
    psql(`insert into perf_seed.marker values ('${MARKER_ID}', '${marker(ids)}'::jsonb)`, { db });
  }
}

const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync('node', ['tools/kpi/k3-ready.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, RECORD_INDEX: '', ...env },
  });

describe('k3-ready', () => {
  it('reads a ready K3 index as ready', () => {
    stage();
    const r = run(['--db', db]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^k3-ready: ready \(/);
  });

  it('reads one field that is not ready as not ready', () => {
    stage({ ready: [true, false, true] });
    const r = run(['--db', db]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^k3-ready: not ready: /);
    // The T08C rule covers every row, not only the K3 fields: another tenant's field that is
    // not ready makes the index not ready too.
    stage();
    psql(
      `insert into tenant.record_index_fields values ('${randomUUID()}', '${type}', '${randomUUID()}', false)`,
      { db },
    );
    const other = run(['--db', db]);
    expect(other.status).toBe(1);
    expect(other.stdout).toMatch(/^k3-ready: not ready: 1 of 4 index fields are not ready/);
  });

  it('reads no index rows as not ready', () => {
    psql(`delete from tenant.record_index_fields`, { db });
    const r = run(['--db', db]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^k3-ready: not ready: /);
  });

  it('reads a missing K3 marker or type field as not ready', () => {
    stage({ marker: false });
    expect(run(['--db', db]).status).toBe(1);
    stage({ omit: 'day' });
    expect(run(['--db', db]).status).toBe(1);
  });

  it('reads RECORD_INDEX=off as not ready', () => {
    stage();
    const r = run(['--db', db], { RECORD_INDEX: 'off' });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^k3-ready: not ready: /);
    expect(verdict({}, { RECORD_INDEX: 'off' }).code).toBe(1);
  });

  it('cannot check a database that does not exist, and never says ready', () => {
    const r = run(['--db', 'erp_k3ready_absent']);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^k3-ready: cannot check: /);
    expect(r.stdout).not.toContain('ready (');
    expect(r.stderr).not.toContain('ready (');
  });

  it('runs through sh -c inside $( ) as a plan check runs it', () => {
    stage();
    const r = spawnSync(
      'sh',
      ['-c', `out="$(node tools/kpi/k3-ready.mjs --db ${db})" && echo "ok:$out"`],
      { encoding: 'utf8', env: { ...process.env, RECORD_INDEX: '' } },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('ok:k3-ready: ready (');
  });

  it('keeps the marker id and the indexed keys of tools/perf/model.ts', () => {
    expect(MARKER_ID).toBe(MODEL_MARKER);
    expect([...INDEXED_KEYS]).toEqual([...MODEL_KEYS]);
  });
});
