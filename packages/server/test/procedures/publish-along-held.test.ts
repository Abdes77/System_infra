// Two rules of `publishCheck` (configuration.md §7.14) in their parts: a link comes to delete its
// record along only by who may read and delete them all (`fieldsCascading`, and which record types
// are left out), and which stored things make a role id one that somebody still has
// (`rolesStillHeld`). That both refuse a publish and a rollback is in `publish-delegation.cases.ts`.
import type { ConfigStack } from '@erp/config';
import type { PublishCheckInput, PublishCheckTx } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { AccessPolicy, AccessRule, SchemaView } from '@erp/records/model';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { fieldsCascading } from '../../src/procedures/formula-publish.ts';
import { publishCheck, rolesStillHeld } from '../../src/procedures/publishing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const id = (n: number) => `0190f830-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [JOB, ACCOUNT, OTHER, LINK, ROLE, USER, SECOND] = [1, 2, 3, 4, 5, 6, 7].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const yes = { allow: true } as const;
const some = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { value: USER } } },
};

describe('a link that comes to delete its record along', () => {
  interface Link {
    on?: string;
    to?: string;
    onDelete?: string;
  }
  const schema = (link: Link | null): SchemaView =>
    ({
      types: [JOB, ACCOUNT, OTHER].map((typeId) => ({
        id: typeId,
        key: `x_${typeId.slice(-2)}`,
        storage: 'json',
        fields:
          link !== null && (link.on ?? JOB) === typeId
            ? [
                {
                  id: LINK,
                  key: 'x_link',
                  type: 'reference',
                  targetTypeId: link.to ?? ACCOUNT,
                  ...(link.onDelete === undefined ? {} : { onDelete: link.onDelete }),
                },
              ]
            : [],
      })),
    }) as unknown as SchemaView;
  const rights = (read: object, remove: object): AccessPolicy =>
    ({
      types: {
        [JOB]: { read, create: yes, update: yes, delete: remove, hidden: [], readonly: [] },
      },
    }) as unknown as AccessPolicy;
  const no = { allow: false };
  const judged = (
    was: Link | null,
    now: Link | null,
    policy = rights(yes, no),
    template: { was: Link | null; now: Link | null } = { was: null, now: null },
  ) =>
    fieldsCascading({
      prev: schema(was),
      next: schema(now),
      policy,
      below: () => ({ prev: schema(template.was), next: schema(template.now) }),
    }).map((c) => [c.typeId, c.issue.path, c.issue.message]);
  const along: Link = { onDelete: 'cascade' };
  const clear: Link = { onDelete: 'clear' };
  const refused = [[JOB, `objects.${LINK}`, 'field_cascades']];

  it('needs the right to read and to delete every record of the linking type', () => {
    const via = { allow: true, via: [{ field: LINK }] };
    for (const [read, remove] of [
      [yes, no],
      [yes, some],
      [yes, via],
      [some, yes],
      [via, yes],
      [no, yes],
    ] as [AccessRule, AccessRule][]) {
      expect(judged(clear, along, rights(read, remove))).toEqual(refused);
    }
    expect(judged(clear, along, rights(yes, yes))).toEqual([]);
    expect(judged(clear, along, { types: {} })).toEqual(refused);
  });

  it('is new, or is one with another target or on another record type', () => {
    expect(judged(null, along)).toEqual(refused);
    expect(judged({}, along)).toEqual(refused);
    expect(judged({ onDelete: 'block' }, along)).toEqual(refused);
    expect(judged({ ...along, to: OTHER }, along)).toEqual(refused);
    // The same id on a type of the publisher's own earns nothing for this one.
    expect(judged({ ...along, on: OTHER }, along)).toEqual(refused);
    expect(judged(along, along)).toEqual([]);
    expect(judged(along, clear)).toEqual([]);
    expect(judged(along, null)).toEqual([]);
  });

  it("the template's own comes and goes with it; what the workspace changed is judged when it comes back", () => {
    const at = (was: Link | null, now: Link | null) => ({ was, now });
    const policy = rights(yes, no);
    expect(judged(null, along, policy, at(null, along))).toEqual([]);
    expect(judged(clear, along, policy, at(clear, along))).toEqual([]);
    expect(judged(null, along, policy, at(along, along))).toEqual(refused);
    expect(judged(clear, along, policy, at(along, along))).toEqual(refused);
    expect(judged(clear, along, policy, at(clear, clear))).toEqual(refused);
    // Taken out while the template's own did not delete along, back with a version that does.
    expect(judged(null, along, policy, at(clear, along))).toEqual(refused);
    expect(judged(clear, along, policy, at(null, along))).toEqual(refused);
  });

  describe('on a record type that holds nothing of anybody else', () => {
    const en = (text: string) => ({ en: text });
    const type = (typeId: string, more: object = {}) => ({
      id: typeId,
      kind: 'record_type',
      key: `x_t${typeId.slice(-2)}`,
      rev: 1,
      body: { name: en('T'), pluralName: en('T'), storage: 'json', ...more },
    });
    const link = {
      id: LINK,
      kind: 'field',
      key: 'x_link',
      rev: 1,
      body: {
        typeId: JOB,
        type: 'reference',
        name: en('L'),
        order: 1,
        targetTypeId: ACCOUNT,
        onDelete: 'cascade',
      },
    };
    const role = (grants: object, rules: object, roleId = ROLE) => ({
      id: roleId,
      kind: 'role',
      key: `x_r${roleId.slice(-2)}`,
      rev: 1,
      body: { name: en('R'), grants, rules },
    });
    const stack = (...objects: object[]) =>
      ({ layers: [], doc: { schemaVersion: 1, objects } }) as unknown as ConfigStack;
    /** The messages at the link, for a publisher who holds `ROLE`; `null`: nobody publishes. */
    async function atLink(
      before: ConfigStack,
      after: ConfigStack,
      answers: { fresh?: boolean; others?: boolean },
      userId: string | null = USER,
    ) {
      const input: PublishCheckInput = {
        before,
        after,
        roleIdsOf: async () => [ROLE],
        inTransaction: async (run) => {
          const query = async (sql: string, params: unknown[] = []) =>
            sql.includes('tenant.record_versions') && answers.others
              ? (params[1] as string[]).map((x) => ({ id: x }))
              : [];
          return run({ tenantId: id(9), query } as unknown as PublishCheckTx);
        },
        neverHeld: async (ids) => (answers.fresh ? [...ids] : []),
        lastFields: async () => new Map(),
        lastHeld: async () => new Map(),
      };
      const check = publishCheck({ userId, staffId: null }, {}, {} as TenantDb);
      const issues = await check(input).then(
        () => [],
        (e: { issues: { path: string; message?: string }[] }) => e.issues,
      );
      return issues.filter((i) => i.path === `objects.${LINK}`).map((i) => i.message);
    }
    const maker = role(
      { 'config.edit.data': true, 'config.publish': true },
      { [ACCOUNT]: { read: yes } },
    );
    /** The write creates the type and lets the publisher read it, but not delete its records. */
    const makes = (grants: object) => {
      const own = (rules: object) => role(grants, { [ACCOUNT]: { read: yes }, ...rules });
      return [
        stack(type(ACCOUNT), own({})),
        stack(type(ACCOUNT), type(JOB), link, own({ [JOB]: { read: yes } })),
      ] as const;
    };
    const data = { 'config.edit.data': true, 'config.publish': true };

    it('one the write creates, by who may edit record types', async () => {
      expect(await atLink(...makes(data), { fresh: true })).toEqual([]);
      expect(await atLink(...makes(data), { fresh: true, others: true })).toEqual([
        'field_cascades',
      ]);
      expect(await atLink(...makes(data), {})).toEqual(['field_cascades']);
      expect(await atLink(...makes({ 'config.publish': true }), { fresh: true })).toEqual([
        'field_cascades',
      ]);
      expect(await atLink(...makes(data), { fresh: true }, null)).toEqual(['field_cascades']);
    });

    /** The same publisher, who already reads the records of the type. */
    const sees = role(data, { [ACCOUNT]: { read: yes }, [JOB]: { read: yes } });

    it('one of theirs that no role works with, never one in a table of its own', async () => {
      const live = (more: object, ...roles: object[]) =>
        [
          stack(type(ACCOUNT), type(JOB, more), ...roles),
          stack(type(ACCOUNT), type(JOB, more), link, ...roles),
        ] as const;
      expect(await atLink(...live({}, maker), {})).toEqual([]);
      // Hidden from them and others wrote there: refused already, and said once.
      expect(await atLink(...live({}, maker), { others: true })).toEqual(['field_hidden']);
      expect(await atLink(...live({}, sees), {})).toEqual(['field_cascades']);
      const table = { storage: 'table', table: 'invoices' };
      expect(await atLink(...live(table, maker), {})).toEqual(['field_hidden']);
      expect(await atLink(...live(table, sees), {})).toEqual(['field_cascades']);
    });

    it('a new role that nobody has yet is no reason to judge the roles that follow a link', async () => {
      const follows = role(
        {},
        { [JOB]: { read: { allow: true, via: [{ field: LINK }] } } },
        SECOND,
      );
      const opens = role({}, { [ACCOUNT]: { read: yes } }, id(8));
      const base = [type(ACCOUNT), type(JOB), link, maker, follows];
      const run = publishCheck({ userId: USER, staffId: null }, {}, {} as TenantDb);
      const write = (held: boolean) =>
        run({
          before: stack(...base),
          after: stack(...base, opens),
          roleIdsOf: async () => [ROLE],
          inTransaction: async (go) =>
            go({
              tenantId: id(9),
              query: async (sql: string) =>
                held && sql.includes('tenant.user_roles u') ? [{ id: id(8) }] : [],
            } as unknown as PublishCheckTx),
          neverHeld: async () => [],
          lastFields: async () => new Map(),
          lastHeld: async () => new Map(),
        });
      await expect(write(false)).resolves.toBeUndefined();
      await expect(write(true)).rejects.toMatchObject({
        issues: [
          { path: `objects.${SECOND}`, code: 'exceeds_own_rights' },
          { path: `objects.${id(8)}`, code: 'exceeds_own_rights', message: 'role_still_held' },
        ],
      });
    });
  });
});

describe('a role id that somebody still has', () => {
  it('is one that a member, a portal user, a live key, an endpoint, a sign-on or a group names', async () => {
    const { tenantId } = await createTestTenant();
    const { tenantId: elsewhere } = await createTestTenant();
    const names = [
      'member',
      'portal',
      'key',
      'revoked',
      'endpoint',
      'signon',
      'group',
      'unit',
      'none',
    ];
    const role = Object.fromEntries(names.map((n) => [n, newId()])) as Record<string, string>;
    try {
      const fill = async (tenant: string, of: Record<string, string>) => {
        const rows: [string, unknown[]][] = [
          ['user_roles (tenant_id, user_id, role_id) values ($1, $2, $3)', [newId(), of.member]],
          [
            "portal_users (tenant_id, id, email, name, role_ids) values ($1, $2, 'a@example.test', 'A', array[$3::uuid])",
            [newId(), of.portal],
          ],
          ...(['key', 'revoked'] as const).map((k): [string, unknown[]] => [
            `api_keys (tenant_id, id, name, role_id, secret_hash, last4, created_by, status)
               values ($1, $2, 'K', $3, repeat('a', 64), 'abcd', $2, $4)`,
            [newId(), of[k], k === 'key' ? 'active' : 'revoked'],
          ]),
          [
            `webhook_endpoints (tenant_id, id, name, url, host, events, role_id, secret_box)
               values ($1, $2, 'W', 'https://example.test/', 'example.test', array['record.created'], $3, '{}')`,
            [newId(), of.endpoint],
          ],
          [
            "sso_connections (tenant_id, id, protocol, name, default_role_ids) values ($1, $2, 'oidc', 'S', array[$3::uuid])",
            [newId(), of.signon],
          ],
          ...(['group', 'unit'] as const).map((k): [string, unknown[]] => [
            'directory_group_map (tenant_id, group_id, target_kind, target_id) values ($1, $2, $4, $3)',
            [newId(), of[k], k === 'group' ? 'role' : 'org_unit'],
          ]),
        ];
        await withConn('client', 'tenant', async (c) => {
          await c.query('begin');
          await c.query("select set_config('app.tenant_id', $1, true)", [tenant]);
          for (const [sql, params] of rows) {
            await c.query(`insert into tenant.${sql}`, [tenant, ...params]);
          }
          await c.query('commit');
        });
      };
      await fill(tenantId, role);
      // Another workspace that names the last one says nothing of this one.
      await fill(elsewhere, Object.fromEntries(names.map((n) => [n, role.none as string])));
      const held = await getTenantDb(tenantId).read((tx) =>
        rolesStillHeld(tx as unknown as PublishCheckTx, Object.values(role)),
      );
      const by = names.filter((n) => held.has(role[n] as string));
      expect(by).toEqual(['member', 'portal', 'key', 'endpoint', 'signon', 'group']);
    } finally {
      await purgeTenant(tenantId);
      await purgeTenant(elsewhere);
    }
  });
});
