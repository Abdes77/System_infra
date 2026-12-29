// What a firing of a scheduled import stores for the job `records.import` (track TIMPDW, review of
// 23 December 2026): lines of a command id and cells and nothing else. A `version` belongs to lines
// of a later module of the server alone, so a member of that name in the outside system's rows is
// never one.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { onRows } from '../datasources/workspace.ts';
import { type FireWorld, fireWorld, tag } from './fire-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.setConfig({ testTimeout: 60_000 });

let x: FireWorld;
beforeAll(async () => {
  x = await fireWorld();
  await x.reset();
}, 180_000);
afterAll(() => x?.close(), 60_000);

it('IVC-09 a firing stores lines with exactly commandId and cells', async () => {
  const code = `lines-${tag()}`;
  const items = [0, 1].map((i) => ({ code: `${code}-${i}`, note: 'first', version: 7 }));
  const s = await x.schedule({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  expect(await x.fire(s.id)).toBe('done');
  const [started] = await x.imports(s.id);
  const chunks = (await onRows(
    x.tenantId,
    `select lines from tenant.import_chunks where tenant_id = $1::uuid and import_id = $2::uuid`,
    [started?.id],
  )) as { lines: Record<string, unknown>[] }[];
  const lines = chunks.flatMap((c) => c.lines);
  expect(lines.map((l) => Object.keys(l).sort())).toEqual([
    ['cells', 'commandId'],
    ['cells', 'commandId'],
  ]);
  expect(lines.map((l) => l.cells)).toEqual(items.map((i) => [i.code, i.note]));
});
