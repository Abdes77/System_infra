// Helpers of the shell's tests: `me.shell` of a member, the real request context behind it, and
// entries a test makes.
import { createRoleCache } from '@erp/permissions/server';
import { expect } from 'vitest';
import { type TenantContext, tenantContext } from '../../src/middleware/context.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { buildMe } from '../../src/procedures/me.ts';
import type { ShellEntry } from '../../src/shell/registry.ts';
import { testApp } from '../../src/testing.ts';

export interface Answered {
  key: string;
  labelKey: string;
  to: string;
  icon?: string;
  group?: string;
}
export interface Shell {
  user: Answered[];
  settings: Answered[];
  menu: Answered[];
  numbers: { key: string; pageId?: string; count: number; textKey: string }[];
  ask: boolean;
}
export interface Me {
  locked: boolean;
  inbox?: { unread: number };
  approvals?: { open: number };
  shell?: Shell;
}

/** An app that reads the features, the billing state and the roles as they are now. */
export const freshApp = (router?: typeof procedures) =>
  testApp({
    roles: createRoleCache({ ttlMs: 0 }),
    now: () => 0,
    ...(router ? { router } : {}),
  });

type Session = { cookie: string };

export async function meOf(session: Session, host: string, app = freshApp()): Promise<Me> {
  const res = await app.as(session, host).call('me.get');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Me;
}

/** `me.shell` of a member; the test fails when it is absent. */
export async function shellAnswer(
  session: Session,
  host: string,
  app = freshApp(),
): Promise<Shell> {
  const { shell } = await meOf(session, host, app);
  if (!shell) throw new Error('me.get answered no shell');
  return shell;
}

/** The context the request path gives `me.get` for this session. */
export async function contextOf(session: Session, host: string): Promise<TenantContext> {
  let seen: TenantContext | undefined;
  const get = impl.me.get.handler(({ context }) => {
    seen = tenantContext(context);
    return buildMe(seen);
  });
  await meOf(session, host, freshApp({ ...procedures, me: { ...procedures.me, get } }));
  if (!seen) throw new Error('the handler was not called');
  return seen;
}

/** An entry of the menu that every member has, changed by `over`. */
export const entry = (key: string, over: Partial<ShellEntry> = {}): ShellEntry => ({
  key,
  place: 'menu',
  labelKey: `test:${key}`,
  opens: { route: `/${key}` },
  feature: 'core',
  order: 10,
  ...over,
});

export const keysOf = (list: readonly { key: string }[]): string =>
  list.map((e) => e.key).join(' ');
