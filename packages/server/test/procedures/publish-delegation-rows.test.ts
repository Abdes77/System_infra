// T12DS06: the delegation rule on publish and rollback, on a tenant in storage 2 (one row per
// object). The cases, and what they prove, are in `publish-delegation.cases.ts`.
import { closeConnections } from '@erp/db/testing';
import { afterAll, vi } from 'vitest';
import { publishDelegationCases } from './publish-delegation.cases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

publishDelegationCases('storage 2');
